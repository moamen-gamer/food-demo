-- ===== صاحب المطعم مالوش غير المنيو + فتح/قفل المطعم ======================
-- الـRLS بيسمح للصاحب يعدّل صف مطعمه وصفوف طلباته. الحاجز ده بيقفل الأعمدة:
-- المطعم: بس is_open / open_time / close_time / closed_days
-- الطلب: بس status (قبول/رفض/تسليم) وأي عمود وقت بيتحدث مع الحالة
-- حساب المنصة مش متأثر (is_platform_admin).

create or replace function public.owner_guard_restaurant_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if public.is_platform_admin() then return new; end if;
  if auth.uid() is null or auth.uid() is distinct from old.owner_id then return new; end if;
  for k in select jsonb_object_keys(to_jsonb(new)) loop
    if k in ('is_open','open_time','close_time','closed_days') then continue; end if;
    if to_jsonb(new) -> k is distinct from to_jsonb(old) -> k then
      raise exception 'OWNER_CANNOT_CHANGE_%', upper(k) using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists trg_owner_guard_restaurant on public.restaurants;
create trigger trg_owner_guard_restaurant
  before update on public.restaurants
  for each row execute function public.owner_guard_restaurant_update();

create or replace function public.owner_guard_order_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if public.is_platform_admin() then return new; end if;
  if auth.uid() is null then return new; end if;
  if not exists (select 1 from public.restaurants r
                  where r.id = old.restaurant_id and r.owner_id = auth.uid()) then
    return new;
  end if;
  for k in select jsonb_object_keys(to_jsonb(new)) loop
    if k = 'status' or k like '%\_at' then continue; end if;
    if to_jsonb(new) -> k is distinct from to_jsonb(old) -> k then
      raise exception 'OWNER_CANNOT_CHANGE_%', upper(k) using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists trg_owner_guard_order on public.orders;
create trigger trg_owner_guard_order
  before update on public.orders
  for each row execute function public.owner_guard_order_update();

revoke execute on function public.owner_guard_restaurant_update() from anon, authenticated;
revoke execute on function public.owner_guard_order_update() from anon, authenticated;
