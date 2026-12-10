-- ==========================================================================
-- Alex Food — صلاحيات صاحب المطعم
-- صاحب المطعم يعمل 3 حاجات بس:
--   1) يعدّل منيو مطعمه (الأصناف والأسعار)
--   2) يستقبل طلبات مطعمه ويقبلها/يرفضها ويغيّر حالتها
--   3) يفتح/يقفل مطعمه ويظبط مواعيده
-- كل حاجة تانية ممنوعة في قاعدة البيانات نفسها، مش في الواجهة بس.
-- ==========================================================================

-- مطعم الحساب الحالي (لو صاحب مطعم)
create or replace function public.owner_restaurant_id()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select id from public.restaurants where owner_id = auth.uid() limit 1;
$$;
grant execute on function public.owner_restaurant_id() to authenticated;

-- ---------------------------------------------------------------------------
-- 1) المطاعم: صاحب المطعم يعدّل صفّه هو بس (والحقول المسموحة بس، تحت)
-- ---------------------------------------------------------------------------
drop policy if exists "owner update own restaurant" on public.restaurants;
create policy "owner update own restaurant" on public.restaurants
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create or replace function public.guard_restaurant_owner_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- خدمة/SQL editor من غير مستخدم: مسموح
  if auth.uid() is null then return new; end if;
  -- صاحب المنصة: كل حاجة
  if public.is_platform_admin() then return new; end if;
  -- ربط مطعم بكود (owner_claim): الدالة نفسها بتعلّم المعاملة
  if coalesce(current_setting('af.owner_claim', true), '') = '1' then return new; end if;

  -- أي حساب تاني: لازم يكون صاحب المطعم ده
  if old.owner_id is distinct from auth.uid() then
    raise exception 'NOT_YOUR_RESTAURANT' using errcode = '42501';
  end if;

  -- صاحب المطعم مسموح له يغيّر: فتح/قفل + المواعيد + أيام الإجازة. وبس.
  if (new.name, new.cuisine, new.cuisine_label, new.area, new.cover, new.rating,
      new.delivery_time, new.delivery_fee, new.min_order, new.free_delivery_over,
      new.whatsapp_number, new.phone_number, new.tag, new.sort_order, new.owner_id,
      new.delivery_areas, new.area_fees, new.commission_rate, new.created_at)
     is distinct from
     (old.name, old.cuisine, old.cuisine_label, old.area, old.cover, old.rating,
      old.delivery_time, old.delivery_fee, old.min_order, old.free_delivery_over,
      old.whatsapp_number, old.phone_number, old.tag, old.sort_order, old.owner_id,
      old.delivery_areas, old.area_fees, old.commission_rate, old.created_at)
  then
    raise exception 'OWNER_FIELD_NOT_ALLOWED' using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists restaurants_owner_guard on public.restaurants;
create trigger restaurants_owner_guard before update on public.restaurants
  for each row execute function public.guard_restaurant_owner_write();

-- صاحب المطعم مايقدرش يضيف أو يحذف مطاعم
drop policy if exists "owner insert restaurant" on public.restaurants;
drop policy if exists "owner delete restaurant" on public.restaurants;

-- ---------------------------------------------------------------------------
-- 2) الأصناف: صاحب المطعم يضيف/يعدّل/يحذف أصناف مطعمه بس، وماينقلش صنف لمطعم تاني
-- ---------------------------------------------------------------------------
drop policy if exists "owner write own dishes" on public.dishes;
create policy "owner write own dishes" on public.dishes
  for all to authenticated
  using (restaurant_id in (select id from public.restaurants where owner_id = auth.uid()))
  with check (restaurant_id in (select id from public.restaurants where owner_id = auth.uid()));

create or replace function public.guard_dish_owner_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_mine text;
begin
  if auth.uid() is null then return new; end if;
  if public.is_platform_admin() then return new; end if;

  v_mine := public.owner_restaurant_id();
  if v_mine is null or new.restaurant_id is distinct from v_mine then
    raise exception 'NOT_YOUR_RESTAURANT' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    if new.restaurant_id is distinct from old.restaurant_id then
      raise exception 'DISH_RESTAURANT_LOCKED' using errcode = '42501';
    end if;
    if (new.id, new.created_at) is distinct from (old.id, old.created_at) then
      raise exception 'OWNER_FIELD_NOT_ALLOWED' using errcode = '42501';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists dishes_owner_guard on public.dishes;
create trigger dishes_owner_guard before insert or update on public.dishes
  for each row execute function public.guard_dish_owner_write();

-- ---------------------------------------------------------------------------
-- 3) الطلبات: صاحب المطعم يغيّر حالة الطلب بس (قبول/رفض/في الطريق/اتسلّم)
-- ---------------------------------------------------------------------------
create or replace function public.guard_order_owner_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;
  if public.is_platform_admin() then return new; end if;

  if new.restaurant_id is distinct from old.restaurant_id then
    raise exception 'ORDER_RESTAURANT_LOCKED' using errcode = '42501';
  end if;

  if (new.code, new.customer_name, new.customer_phone, new.address, new.notes,
      new.subtotal, new.delivery_fee, new.total, new.created_at, new.customer_id,
      new.area_id, new.canceled_at)
     is distinct from
     (old.code, old.customer_name, old.customer_phone, old.address, old.notes,
      old.subtotal, old.delivery_fee, old.total, old.created_at, old.customer_id,
      old.area_id, old.canceled_at)
  then
    raise exception 'OWNER_FIELD_NOT_ALLOWED' using errcode = '42501';
  end if;

  if new.status is distinct from old.status
     and new.status not in ('accepted', 'rejected', 'on_the_way', 'delivered') then
    raise exception 'ORDER_STATUS_NOT_ALLOWED' using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists orders_owner_guard on public.orders;
create trigger orders_owner_guard before update on public.orders
  for each row execute function public.guard_order_owner_write();

-- ---------------------------------------------------------------------------
-- 4) الدوال (RPC): كل واحدة تبقى على قد صلاحية اللي بيناديها
-- ---------------------------------------------------------------------------
-- التقييمات: صاحب المنصة يشوف الكل، صاحب المطعم يشوف تقييمات مطعمه بس
create or replace function public.panel_reviews()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_mine text; v_admin boolean;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  v_admin := public.is_platform_admin();
  v_mine := public.owner_restaurant_id();
  if not v_admin and v_mine is null then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', v.id, 'order_code', o.code, 'restaurant_id', v.restaurant_id,
             'restaurant_name', r.name, 'rating', v.rating, 'comment', v.comment,
             'status', v.status, 'created_at', v.created_at,
             'customer_name', o.customer_name)
           order by v.created_at desc)
      from public.reviews v
      left join public.orders o on o.id = v.order_id
      left join public.restaurants r on r.id = v.restaurant_id
     where v_admin or v.restaurant_id = v_mine), '[]'::jsonb);
end $$;

-- إخفاء/نشر تقييم: صاحب المنصة بس
create or replace function public.panel_review_status(p_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_status not in ('published','hidden') then raise exception 'STATUS_INVALID'; end if;
  update public.reviews set status = p_status where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- عناوين العملاء: صاحب المنصة بس
create or replace function public.panel_customer_addresses(p_customer_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return coalesce(( select jsonb_agg(jsonb_build_object('customer_id', a.customer_id, 'label', a.label,
      'area_name', a.area_name, 'details', a.details, 'is_default', a.is_default)
      order by a.is_default desc, a.created_at)
    from public.addresses a where a.customer_id = any(p_customer_ids)), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- 5) الصلاحيات على الجداول: مفيش كتابة مباشرة لغير المسموح
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.customers            from anon, authenticated;
revoke insert, update, delete on public.customer_sessions    from anon, authenticated;
revoke insert, update, delete on public.addresses            from anon, authenticated;
revoke insert, update, delete on public.reviews              from anon, authenticated;
revoke insert, update, delete on public.restaurant_owner_codes from anon, authenticated;
revoke insert, update, delete on public.platform_settings    from anon, authenticated;
revoke insert, update, delete on public.area_status          from anon, authenticated;
revoke insert, update, delete on public.customer_favorites   from anon, authenticated;
revoke insert, update, delete on public.order_items          from authenticated;
revoke insert, update, delete on public.restaurants          from anon;
revoke insert, update, delete on public.dishes               from anon;
revoke insert, update, delete on public.orders               from anon;

-- ---------------------------------------------------------------------------
-- 6) ربط المطعم بكود: الدالة بتعلّم المعاملة إن ده ربط مش تعديل عادي
-- ---------------------------------------------------------------------------
create or replace function public.owner_claim(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_rid text;
  v_taken uuid;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_code is null or btrim(p_code) = '' then
    raise exception 'CODE_REQUIRED' using errcode = '22023';
  end if;

  select restaurant_id into v_rid
    from public.restaurant_owner_codes
   where upper(code) = upper(btrim(p_code));

  if v_rid is null then
    raise exception 'CODE_INVALID' using errcode = '22023';
  end if;

  select owner_id into v_taken from public.restaurants where id = v_rid;
  if v_taken is not null and v_taken <> v_uid then
    raise exception 'ALREADY_LINKED' using errcode = '22023';
  end if;

  perform set_config('af.owner_claim', '1', true);
  update public.restaurants set owner_id = v_uid where id = v_rid;
  perform set_config('af.owner_claim', '', true);
  delete from public.restaurant_owner_codes where restaurant_id = v_rid;

  return jsonb_build_object('ok', true, 'restaurant_id', v_rid);
end;
$$;
grant execute on function public.owner_claim(text) to authenticated;
