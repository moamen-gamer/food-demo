-- ==========================================================================
-- Alex Food — مناديب التوصيل (المرحلة الأولى)
-- شغّل الملف ده مرة واحدة بعد orders.sql (آمن لو اتعاد تشغيله).
--
-- الفكرة: المطعم اللي مالوش مناديب بتوعه بيطلب مندوب من البول.
-- الطلب بيتعلّم needs_courier، أي مندوب مسجّل بيشوفه، بيقبله، بيستلم، وبيسلّم.
-- كل حاجة من ناحية المندوب بتمر على فنكشنز محمية (security definer)،
-- فالمندوب مش شايف أي بيانات غير الطلبات المتاحة وطلباته هو بس.
-- ==========================================================================

-- 1) جدول المناديب ---------------------------------------------------------
create table if not exists public.couriers (
  id           uuid primary key references auth.users(id) on delete cascade,
  name         text not null default '',
  email        text not null default '',
  phone        text not null default '',
  is_available boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.couriers enable row level security;
-- مفيش أي وصول مباشر: كل حاجة عبر الفنكشنز المحمية تحت
revoke all on public.couriers from anon, authenticated;

-- 2) أعمدة المندوب على الطلب -----------------------------------------------
alter table public.orders add column if not exists needs_courier       boolean not null default false;
alter table public.orders add column if not exists courier_id          uuid references public.couriers(id) on delete set null;
alter table public.orders add column if not exists courier_requested_at timestamptz;
alter table public.orders add column if not exists courier_taken_at     timestamptz;

create index if not exists orders_courier_pool_idx on public.orders (needs_courier, courier_id, status);
create index if not exists orders_courier_idx      on public.orders (courier_id, created_at desc);

-- 3) المطعم: عنده مناديب بتوعه ولا لأ ---------------------------------------
alter table public.restaurants add column if not exists has_own_courier boolean not null default false;

-- 4) حاجز أعمدة صاحب المطعم: نسمح كمان بأعمدة المندوب ----------------------
-- (الحاجز الأصلي في owner-write-scope.sql؛ ده نفس الكود + الأعمدة الجديدة)
create or replace function public.owner_guard_restaurant_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if public.is_platform_admin() then return new; end if;
  if auth.uid() is null or auth.uid() is distinct from old.owner_id then return new; end if;
  for k in select jsonb_object_keys(to_jsonb(new)) loop
    if k in ('is_open','open_time','close_time','closed_days','has_own_courier') then continue; end if;
    if to_jsonb(new) -> k is distinct from to_jsonb(old) -> k then
      raise exception 'OWNER_CANNOT_CHANGE_%', upper(k) using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;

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
    if k = 'status' or k like '%\_at'
       or k in ('needs_courier','courier_id','courier_requested_at','courier_taken_at') then continue; end if;
    if to_jsonb(new) -> k is distinct from to_jsonb(old) -> k then
      raise exception 'OWNER_CANNOT_CHANGE_%', upper(k) using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;

revoke execute on function public.owner_guard_restaurant_update() from anon, authenticated;
revoke execute on function public.owner_guard_order_update() from anon, authenticated;

-- 5) المندوب: تسجيل / حالة / بياناته ---------------------------------------
create or replace function public.courier_register(p_name text default null, p_phone text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_row public.couriers%rowtype;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select u.email into v_email from auth.users u where u.id = v_uid;

  insert into public.couriers (id, name, email, phone)
  values (v_uid, coalesce(btrim(p_name), ''), coalesce(v_email, ''), coalesce(btrim(p_phone), ''))
  on conflict (id) do update
     set name  = case when coalesce(btrim(p_name), '')  <> '' then btrim(p_name)  else public.couriers.name  end,
         phone = case when coalesce(btrim(p_phone), '') <> '' then btrim(p_phone) else public.couriers.phone end,
         email = coalesce(nullif(excluded.email, ''), public.couriers.email),
         updated_at = now()
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id, 'name', v_row.name, 'email', v_row.email,
    'phone', v_row.phone, 'is_available', v_row.is_available,
    'has_phone', v_row.phone <> ''
  );
end $$;

create or replace function public.courier_me()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_row public.couriers%rowtype;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.couriers where id = v_uid;
  if v_row.id is null then
    return jsonb_build_object('registered', false);
  end if;
  return jsonb_build_object(
    'registered', true, 'id', v_row.id, 'name', v_row.name, 'email', v_row.email,
    'phone', v_row.phone, 'is_available', v_row.is_available, 'has_phone', v_row.phone <> ''
  );
end $$;

create or replace function public.courier_set_available(p_available boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_row public.couriers%rowtype;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  update public.couriers
     set is_available = coalesce(p_available, true), updated_at = now()
   where id = v_uid
  returning * into v_row;
  if v_row.id is null then raise exception 'COURIER_NOT_REGISTERED'; end if;
  return jsonb_build_object('is_available', v_row.is_available);
end $$;

-- 6) الطلبات المتاحة + طلبات المندوب نفسه ----------------------------------
create or replace function public.courier_feed()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me public.couriers%rowtype;
  v_available jsonb;
  v_mine jsonb;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_me from public.couriers where id = v_uid;
  if v_me.id is null then raise exception 'COURIER_NOT_REGISTERED'; end if;

  select coalesce(jsonb_agg(x order by x.created_at), '[]'::jsonb) into v_available from (
    select o.id, o.code, o.status, o.total, o.delivery_fee, o.address, o.notes,
           o.customer_name, o.customer_phone, o.created_at, o.courier_requested_at,
           r.id as restaurant_id, r.name as restaurant_name, r.area as restaurant_area,
           r.phone_number as restaurant_phone,
           (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'options', i.options)), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id) as items
      from public.orders o
      join public.restaurants r on r.id = o.restaurant_id
     where o.needs_courier
       and o.courier_id is null
       and o.status in ('accepted', 'on_the_way')
       and o.created_at > now() - interval '6 hours'
  ) x;

  select coalesce(jsonb_agg(y order by y.courier_taken_at desc nulls last), '[]'::jsonb) into v_mine from (
    select o.id, o.code, o.status, o.total, o.delivery_fee, o.address, o.notes,
           o.customer_name, o.customer_phone, o.created_at, o.courier_taken_at, o.delivered_at,
           r.id as restaurant_id, r.name as restaurant_name, r.area as restaurant_area,
           r.phone_number as restaurant_phone,
           (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'options', i.options)), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id) as items
      from public.orders o
      join public.restaurants r on r.id = o.restaurant_id
     where o.courier_id = v_uid
       and o.created_at > now() - interval '2 days'
  ) y;

  return jsonb_build_object(
    'courier', jsonb_build_object('name', v_me.name, 'phone', v_me.phone, 'is_available', v_me.is_available),
    'available', v_available,
    'mine', v_mine
  );
end $$;

-- 7) قبول الطلب / تحريكه ---------------------------------------------------
create or replace function public.courier_claim(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_c public.couriers%rowtype; v_o public.orders%rowtype;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_c from public.couriers where id = v_uid;
  if v_c.id is null then raise exception 'COURIER_NOT_REGISTERED'; end if;
  if not v_c.is_available then raise exception 'COURIER_NOT_AVAILABLE'; end if;

  update public.orders
     set courier_id = v_uid, courier_taken_at = now(), updated_at = now()
   where id = p_order
     and needs_courier
     and courier_id is null
     and status in ('accepted', 'on_the_way')
  returning * into v_o;

  if v_o.id is null then raise exception 'ORDER_NOT_AVAILABLE'; end if;
  return jsonb_build_object('id', v_o.id, 'code', v_o.code, 'status', v_o.status);
end $$;

create or replace function public.courier_advance(p_order uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_o public.orders%rowtype;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;

  if p_action = 'picked_up' then
    update public.orders
       set status = 'on_the_way', on_the_way_at = coalesce(on_the_way_at, now()), updated_at = now()
     where id = p_order and courier_id = v_uid and status = 'accepted'
    returning * into v_o;
  elsif p_action = 'delivered' then
    update public.orders
       set status = 'delivered', delivered_at = now(), needs_courier = false, updated_at = now()
     where id = p_order and courier_id = v_uid and status in ('on_the_way', 'accepted')
    returning * into v_o;
  elsif p_action = 'release' then
    update public.orders
       set courier_id = null, courier_taken_at = null, updated_at = now()
     where id = p_order and courier_id = v_uid and status = 'accepted'
    returning * into v_o;
  else
    raise exception 'BAD_ACTION';
  end if;

  if v_o.id is null then raise exception 'NOT_YOUR_ORDER_OR_BAD_STATE'; end if;
  return jsonb_build_object('id', v_o.id, 'code', v_o.code, 'status', v_o.status, 'needs_courier', v_o.needs_courier);
end $$;

-- 8) المطعم: طلب مندوب / إلغاء الطلب ---------------------------------------
create or replace function public.request_courier(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_o public.orders%rowtype;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;

  select * into v_o from public.orders where id = p_order;
  if v_o.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  if not (public.is_platform_admin()
          or exists (select 1 from public.restaurants r where r.id = v_o.restaurant_id and r.owner_id = v_uid)) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_o.status not in ('accepted', 'on_the_way') then raise exception 'ORDER_NOT_READY'; end if;
  if v_o.courier_id is not null then raise exception 'ALREADY_ASSIGNED'; end if;

  update public.orders
     set needs_courier = true, courier_requested_at = now(), updated_at = now()
   where id = p_order
  returning * into v_o;

  return jsonb_build_object('id', v_o.id, 'needs_courier', v_o.needs_courier, 'courier_id', v_o.courier_id);
end $$;

create or replace function public.cancel_courier_request(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_o public.orders%rowtype;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;

  select * into v_o from public.orders where id = p_order;
  if v_o.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  if not (public.is_platform_admin()
          or exists (select 1 from public.restaurants r where r.id = v_o.restaurant_id and r.owner_id = v_uid)) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_o.courier_id is not null then raise exception 'ALREADY_ASSIGNED'; end if;

  update public.orders
     set needs_courier = false, updated_at = now()
   where id = p_order
  returning * into v_o;

  return jsonb_build_object('id', v_o.id, 'needs_courier', v_o.needs_courier);
end $$;

-- 9) الصلاحيات -------------------------------------------------------------
revoke execute on function public.courier_register(text, text)      from anon;
revoke execute on function public.courier_me()                      from anon;
revoke execute on function public.courier_set_available(boolean)    from anon;
revoke execute on function public.courier_feed()                    from anon;
revoke execute on function public.courier_claim(uuid)               from anon;
revoke execute on function public.courier_advance(uuid, text)       from anon;
revoke execute on function public.request_courier(uuid)             from anon;
revoke execute on function public.cancel_courier_request(uuid)      from anon;

grant execute on function public.courier_register(text, text)      to authenticated;
grant execute on function public.courier_me()                      to authenticated;
grant execute on function public.courier_set_available(boolean)    to authenticated;
grant execute on function public.courier_feed()                    to authenticated;
grant execute on function public.courier_claim(uuid)               to authenticated;
grant execute on function public.courier_advance(uuid, text)       to authenticated;
grant execute on function public.request_courier(uuid)             to authenticated;
grant execute on function public.cancel_courier_request(uuid)      to authenticated;

-- 10) لوحة المطعم: مين محتاج مندوب ومين المندوب اللي جاي ----------------
create or replace function public.restaurant_courier_orders()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_ids text[];
  v_own boolean := false;
  v_eligible jsonb;
  v_waiting jsonb;
  v_assigned jsonb;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;

  select coalesce(array_agg(id), '{}'::text[]),
         coalesce(bool_and(coalesce(has_own_courier, false)), false)
    into v_ids, v_own
    from public.restaurants where owner_id = v_uid;

  if v_ids is null or array_length(v_ids, 1) is null then
    if public.is_platform_admin() then
      select coalesce(array_agg(id), '{}'::text[]) into v_ids from public.restaurants;
      v_own := false;
    else
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
  end if;

  select coalesce(jsonb_agg(x order by x.created_at), '[]'::jsonb) into v_eligible from (
    select o.id, o.code, o.status, o.total, o.delivery_fee, o.address,
           o.customer_name, o.customer_phone, o.created_at, r.name as restaurant_name,
           (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty)), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id) as items
      from public.orders o
      join public.restaurants r on r.id = o.restaurant_id
     where o.restaurant_id = any(v_ids)
       and not o.needs_courier
       and o.courier_id is null
       and o.status in ('accepted', 'on_the_way')
       and o.created_at > now() - interval '1 day'
  ) x;

  select coalesce(jsonb_agg(y order by y.courier_requested_at), '[]'::jsonb) into v_waiting from (
    select o.id, o.code, o.status, o.total, o.delivery_fee, o.address,
           o.customer_name, o.customer_phone, o.created_at, o.courier_requested_at,
           r.name as restaurant_name,
           (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty)), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id) as items
      from public.orders o
      join public.restaurants r on r.id = o.restaurant_id
     where o.restaurant_id = any(v_ids)
       and o.needs_courier
       and o.courier_id is null
       and o.status in ('accepted', 'on_the_way')
  ) y;

  select coalesce(jsonb_agg(z order by z.courier_taken_at desc), '[]'::jsonb) into v_assigned from (
    select o.id, o.code, o.status, o.total, o.delivery_fee, o.address,
           o.customer_name, o.customer_phone, o.created_at,
           o.courier_taken_at, o.on_the_way_at, o.delivered_at,
           r.name as restaurant_name,
           c.name as courier_name, c.phone as courier_phone,
           (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty)), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id) as items
      from public.orders o
      join public.restaurants r on r.id = o.restaurant_id
      left join public.couriers c on c.id = o.courier_id
     where o.restaurant_id = any(v_ids)
       and o.courier_id is not null
       and o.status <> 'delivered'
       and o.created_at > now() - interval '1 day'
  ) z;

  return jsonb_build_object(
    'has_own_courier', v_own,
    'eligible', v_eligible,
    'waiting', v_waiting,
    'assigned', v_assigned
  );
end $$;

revoke execute on function public.restaurant_courier_orders() from anon;
grant execute on function public.restaurant_courier_orders() to authenticated;

-- 11) إصلاح: صاحب المطعم كان ما يقدرش يحفظ فتح/قفل المطعم ------------------
-- الحاجز القديم كان بيسمح بـ is_open/open_time/close_time/closed_days بس،
-- و trigger الـupdated_at بيشتغل قبله فكان بيرمي OWNER_CANNOT_CHANGE_UPDATED_AT
-- على أي تعديل من صاحب المطعم (فتح/قفل، مواعيد، وحتى has_own_courier).
create or replace function public.owner_guard_restaurant_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if public.is_platform_admin() then return new; end if;
  if auth.uid() is null or auth.uid() is distinct from old.owner_id then return new; end if;
  for k in select jsonb_object_keys(to_jsonb(new)) loop
    if k in ('is_open','open_time','close_time','closed_days','has_own_courier') then continue; end if;
    if k like '%\_at' then continue; end if;
    if to_jsonb(new) -> k is distinct from to_jsonb(old) -> k then
      raise exception 'OWNER_CANNOT_CHANGE_%', upper(k) using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;

revoke execute on function public.owner_guard_restaurant_update() from anon, authenticated;
