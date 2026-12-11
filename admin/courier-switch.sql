-- ==========================================================================
-- Alex Food — سويتش «تفعيل طلب المندوب»
-- شغّل الملف ده مرة واحدة بعد couriers-approval.sql (آمن لو اتعاد تشغيله).
--
-- السويتش متخزّن في app_flags باسم courier_enabled. وهو مقفول:
--   • الفنكشنز بترفض أي طلب مندوب (COURIER_DISABLED) من السيرفر
--   • أي طلب مستني مندوب بيترجّع للمطعم (needs_courier = false) فمحدش يتعلّق
--   • أي طلب ماسكه مندوب لسه ماتسلّمش بيتفكّ عنه
-- ولو اتفتح تاني كل حاجة ترجع زي ما كانت (نفس الفنكشنز + بوابة الموافقة).
-- ==========================================================================

create table if not exists public.app_flags (
  name       text primary key,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.app_flags enable row level security;
revoke all on public.app_flags from anon, authenticated;

insert into public.app_flags (name, enabled)
values ('courier_enabled', false)
on conflict (name) do nothing;

-- قراءة أي فلاج من المتصفح (قراءة بس)
create or replace function public.flag_enabled(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select f.enabled from public.app_flags f where f.name = p_name), false);
$$;
grant execute on function public.flag_enabled(text) to anon, authenticated;

-- الإدارة: قراءة/تغيير الفلاج
create or replace function public.panel_flag(p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return jsonb_build_object('name', p_name, 'enabled', public.flag_enabled(p_name));
end $$;

create or replace function public.panel_set_flag(p_name text, p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_name is null or btrim(p_name) = '' then raise exception 'FLAG_REQUIRED' using errcode = '22023'; end if;

  insert into public.app_flags (name, enabled, updated_at)
  values (p_name, coalesce(p_enabled, false), now())
  on conflict (name) do update set enabled = excluded.enabled, updated_at = now();

  -- قفل خدمة المناديب: نرجّع أي طلب مستني مندوب للمطعم، ونفكّ أي طلب ماسكه مندوب
  if p_name = 'courier_enabled' and not coalesce(p_enabled, false) then
    update public.orders
       set needs_courier = false,
           courier_requested_at = null,
           courier_id = null,
           courier_taken_at = null,
           updated_at = now()
     where needs_courier or courier_id is not null;
  end if;

  return jsonb_build_object('name', p_name, 'enabled', public.flag_enabled(p_name));
end $$;

grant execute on function public.panel_flag(text) to authenticated;
grant execute on function public.panel_set_flag(text, boolean) to authenticated;
revoke execute on function public.panel_flag(text) from anon;
revoke execute on function public.panel_set_flag(text, boolean) from anon;

-- ---------- الفنكشنز المحمية بالسويتش -------------------------------------

create or replace function public.courier_register(p_name text default null, p_phone text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_row public.couriers%rowtype;
begin
  if not public.flag_enabled('courier_enabled') then raise exception 'COURIER_DISABLED' using errcode = '22023'; end if;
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
    'phone', v_row.phone, 'is_available', v_row.is_available, 'approved', v_row.approved,
    'has_phone', v_row.phone <> ''
  );
end $$;

create or replace function public.courier_feed()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me public.couriers%rowtype;
  v_available jsonb;
  v_mine jsonb;
begin
  if not public.flag_enabled('courier_enabled') then raise exception 'COURIER_DISABLED' using errcode = '22023'; end if;
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_me from public.couriers where id = v_uid;
  if v_me.id is null then raise exception 'COURIER_NOT_REGISTERED'; end if;
  if not v_me.approved then raise exception 'COURIER_NOT_APPROVED'; end if;

  select coalesce(jsonb_agg(x order by x.created_at), '[]'::jsonb) into v_available from (
    select o.id, o.code, o.status, o.total, o.delivery_fee, o.created_at, o.courier_requested_at,
           o.area_id,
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
           o.area_id,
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
    'courier', jsonb_build_object('name', v_me.name, 'phone', v_me.phone, 'is_available', v_me.is_available, 'approved', v_me.approved),
    'available', v_available,
    'mine', v_mine
  );
end $$;

create or replace function public.courier_claim(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_c public.couriers%rowtype; v_o public.orders%rowtype;
begin
  if not public.flag_enabled('courier_enabled') then raise exception 'COURIER_DISABLED' using errcode = '22023'; end if;
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_c from public.couriers where id = v_uid;
  if v_c.id is null then raise exception 'COURIER_NOT_REGISTERED'; end if;
  if not v_c.approved then raise exception 'COURIER_NOT_APPROVED'; end if;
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
  if not public.flag_enabled('courier_enabled') then raise exception 'COURIER_DISABLED' using errcode = '22023'; end if;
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

create or replace function public.request_courier(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_o public.orders%rowtype;
begin
  if not public.flag_enabled('courier_enabled') then raise exception 'COURIER_DISABLED' using errcode = '22023'; end if;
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

grant execute on function public.courier_register(text, text)   to authenticated;
grant execute on function public.courier_feed()                 to authenticated;
grant execute on function public.courier_claim(uuid)            to authenticated;
grant execute on function public.courier_advance(uuid, text)    to authenticated;
grant execute on function public.request_courier(uuid)          to authenticated;
