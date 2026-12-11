-- ==========================================================================
-- Alex Food — موافقة الإدارة على المناديب
-- شغّل الملف ده مرة واحدة بعد couriers.sql و couriers-privacy.sql
-- (آمن لو اتعاد تشغيله).
--
-- القاعدة الجديدة: أي مندوب بيسجل بيبقى «مستني موافقة» (approved = false).
-- لحد ما الإدارة توافق من لوحة المنصة: مابيشوفش البول ومش قادر يستلم طلب.
-- الإيقاف (revoke) بيرجّع طلباته الشغالة للبول تاني.
-- ==========================================================================

alter table public.couriers add column if not exists approved boolean not null default false;

-- 1) المندوب: بياناته + حالة الموافقة -------------------------------------
create or replace function public.courier_me()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_row public.couriers%rowtype;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.couriers where id = v_uid;
  if v_row.id is null then
    return jsonb_build_object('registered', false, 'approved', false);
  end if;
  return jsonb_build_object(
    'registered', true, 'id', v_row.id, 'name', v_row.name, 'email', v_row.email,
    'phone', v_row.phone, 'is_available', v_row.is_available, 'approved', v_row.approved,
    'has_phone', v_row.phone <> ''
  );
end $$;

-- 2) التسجيل: بيرجّع حالة الموافقة كمان -----------------------------------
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
    'phone', v_row.phone, 'is_available', v_row.is_available, 'approved', v_row.approved,
    'has_phone', v_row.phone <> ''
  );
end $$;

-- 3) البول: ممنوع غير الموافق عليهم ---------------------------------------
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

-- 4) الاستلام: ممنوع غير الموافق عليهم -------------------------------------
create or replace function public.courier_claim(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_c public.couriers%rowtype; v_o public.orders%rowtype;
begin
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

revoke execute on function public.courier_me() from anon, public;
revoke execute on function public.courier_register(text, text) from anon, public;
revoke execute on function public.courier_feed() from anon, public;
revoke execute on function public.courier_claim(uuid) from anon, public;
grant execute on function public.courier_me() to authenticated;
grant execute on function public.courier_register(text, text) to authenticated;
grant execute on function public.courier_feed() to authenticated;
grant execute on function public.courier_claim(uuid) to authenticated;

-- 5) الإدارة: قائمة المناديب + موافقة/إيقاف ---------------------------------
create or replace function public.panel_couriers()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email,
      'approved', c.approved, 'is_available', c.is_available,
      'created_at', c.created_at,
      'active_orders', (select count(*) from public.orders o
                         where o.courier_id = c.id and o.status in ('accepted','on_the_way')),
      'delivered_orders', (select count(*) from public.orders o
                            where o.courier_id = c.id and o.status = 'delivered')
    ) order by c.approved asc, c.created_at desc)
    from public.couriers c), '[]'::jsonb);
end $$;

create or replace function public.panel_courier_set_approved(p_id uuid, p_approved boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_row public.couriers%rowtype;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  if p_id is null then raise exception 'COURIER_REQUIRED'; end if;

  update public.couriers
     set approved = coalesce(p_approved, false),
         is_available = case when coalesce(p_approved, false) then is_available else false end,
         updated_at = now()
   where id = p_id
  returning * into v_row;
  if v_row.id is null then raise exception 'COURIER_NOT_FOUND'; end if;

  -- إيقاف مندوب شغّال: طلباته الشغالة بترجع للبول
  if not v_row.approved then
    update public.orders
       set courier_id = null,
           courier_taken_at = null,
           needs_courier = true,
           courier_requested_at = coalesce(courier_requested_at, now()),
           status = case when status = 'on_the_way' then 'accepted' else status end,
           updated_at = now()
     where courier_id = p_id
       and status in ('accepted', 'on_the_way');
  end if;

  return jsonb_build_object('id', v_row.id, 'approved', v_row.approved, 'is_available', v_row.is_available);
end $$;

revoke execute on function public.panel_couriers() from anon, public;
revoke execute on function public.panel_courier_set_approved(uuid, boolean) from anon, public;
grant execute on function public.panel_couriers() to authenticated;
grant execute on function public.panel_courier_set_approved(uuid, boolean) to authenticated;
