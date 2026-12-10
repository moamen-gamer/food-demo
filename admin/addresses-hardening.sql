-- ==========================================================================
-- عناوين العميل: ملكية صارمة + افتراضي واحد مضمون في الداتابيز
-- 1) كل دالة بتتأكد إن العنوان بتاع نفس الحساب صاحب التوكن (مش بس بتتجاهله)
-- 2) تريجر بيخلي لكل حساب عنوان افتراضي واحد بس، مهما اتكتب في أي مسار
-- 3) حذف الافتراضي بيرقّي أقدم عنوان تاني بدل ما يسيب الحساب من غير افتراضي
-- ==========================================================================

-- ---------------------------------------------------------------------------
-- 1) عنوان افتراضي واحد لكل حساب (تريجر، مش كود)
-- ---------------------------------------------------------------------------
create or replace function public.addresses_single_default()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.is_default, false) then
    update public.addresses set is_default = false
     where customer_id = new.customer_id and id <> new.id and is_default;
  end if;
  return new;
end $$;

drop trigger if exists addresses_single_default on public.addresses;
create trigger addresses_single_default
before insert or update on public.addresses
for each row execute function public.addresses_single_default();

-- ---------------------------------------------------------------------------
-- 2) حذف الافتراضي بيرقّي اللي بعده
-- ---------------------------------------------------------------------------
create or replace function public.addresses_promote_default()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(old.is_default, false) then
    update public.addresses set is_default = true
     where id = (select a.id from public.addresses a
                  where a.customer_id = old.customer_id
                  order by a.created_at, a.id limit 1);
  end if;
  return null;
end $$;

drop trigger if exists addresses_promote_default on public.addresses;
create trigger addresses_promote_default
after delete on public.addresses
for each row execute function public.addresses_promote_default();

-- ---------------------------------------------------------------------------
-- 3) الدوال: ملكية العنوان بتتأكد قبل أي تعديل
-- ---------------------------------------------------------------------------
create or replace function public.customer_save_address(p_token text, p_label text, p_area_id text, p_area_name text, p_details text, p_is_default boolean default false, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cid uuid; v_id uuid;
begin
  select customer_id into v_cid from public.customer_sessions where token = p_token;
  if v_cid is null then raise exception 'SESSION_INVALID'; end if;
  if coalesce(btrim(p_details), '') = '' then raise exception 'ADDRESS_REQUIRED'; end if;
  if coalesce(p_label, '') not in ('home','work','other') then p_label := 'home'; end if;

  if p_id is null then
    insert into public.addresses(customer_id, label, area_id, area_name, details, is_default)
    values (v_cid, p_label, p_area_id, p_area_name, btrim(p_details), coalesce(p_is_default, false))
    returning id into v_id;
  else
    update public.addresses
       set label = p_label, area_id = p_area_id, area_name = p_area_name,
           details = btrim(p_details), is_default = coalesce(p_is_default, false)
     where id = p_id and customer_id = v_cid
     returning id into v_id;
    if v_id is null then raise exception 'ADDRESS_NOT_FOUND'; end if;
  end if;

  if coalesce(p_is_default, false) then
    update public.addresses set is_default = false where customer_id = v_cid and id <> v_id and is_default;
    update public.addresses set is_default = true where id = v_id;
  elsif not exists (select 1 from public.addresses where customer_id = v_cid and is_default) then
    update public.addresses set is_default = true where id = v_id;
  end if;

  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.customer_delete_address(p_token text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cid uuid; v_n int;
begin
  select customer_id into v_cid from public.customer_sessions where token = p_token;
  if v_cid is null then raise exception 'SESSION_INVALID'; end if;

  delete from public.addresses where id = p_id and customer_id = v_cid;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'ADDRESS_NOT_FOUND'; end if;

  -- التريجر بيرقّي لوحده؛ ده تأمين إضافي لو التريجر اتشال يوم من الأيام
  if not exists (select 1 from public.addresses where customer_id = v_cid and is_default) then
    update public.addresses set is_default = true
     where id = (select id from public.addresses where customer_id = v_cid order by created_at, id limit 1);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.customer_set_default(p_token text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cid uuid; v_id uuid;
begin
  select customer_id into v_cid from public.customer_sessions where token = p_token;
  if v_cid is null then raise exception 'SESSION_INVALID'; end if;

  select id into v_id from public.addresses where id = p_id and customer_id = v_cid;
  if v_id is null then raise exception 'ADDRESS_NOT_FOUND'; end if;

  update public.addresses set is_default = false where customer_id = v_cid and id <> v_id and is_default;
  update public.addresses set is_default = true where id = v_id;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.customer_save_address(text,text,text,text,text,boolean,uuid) to anon, authenticated;
grant execute on function public.customer_delete_address(text,uuid) to anon, authenticated;
grant execute on function public.customer_set_default(text,uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4) الطلب بيشيل رقم العنوان اللي اتطلب بيه (تتبّع، مش نص بس)
-- ---------------------------------------------------------------------------
alter table public.orders add column if not exists address_id uuid;

-- ---------------------------------------------------------------------------
-- 5) تنظيف الداتا القديمة: افتراضي واحد بس لكل حساب، وكل حساب له عنوان له افتراضي
-- ---------------------------------------------------------------------------
update public.addresses a set is_default = false
 where a.is_default
   and a.id <> (select b.id from public.addresses b
                 where b.customer_id = a.customer_id and b.is_default
                 order by b.created_at, b.id limit 1);

update public.addresses a set is_default = true
 where a.id in (select distinct on (customer_id) id from public.addresses order by customer_id, created_at, id)
   and not exists (select 1 from public.addresses b where b.customer_id = a.customer_id and b.is_default);

select customer_id, count(*) as addresses, count(*) filter (where is_default) as defaults
  from public.addresses group by customer_id order by 2 desc;
