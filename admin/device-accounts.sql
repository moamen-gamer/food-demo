-- ==========================================================================
-- Alex Food — حساب مربوط بالجهاز
-- الجهاز بيعمل سر طويل ويحتفظ بيه، والسيرفر بيخزن هاش بس.
-- التوكن بيتولد من السر ده بس، فالرقم لوحده مش مفتاح لأي حاجة.
-- النقاط بقت على الحساب (customer_id) مش على الرقم.
-- ==========================================================================

-- ---------------------------------------------------------------------------
-- 1) الحساب = الجهاز
-- ---------------------------------------------------------------------------
alter table public.customers add column if not exists device_hash text;
alter table public.customers add column if not exists merged_into uuid;
create unique index if not exists customers_device_hash_key on public.customers (device_hash);

create or replace function public.device_code(p_id uuid)
returns text language sql immutable as $$
  select upper(substr(replace(p_id::text, '-', ''), 1, 8));
$$;
grant execute on function public.device_code(uuid) to anon, authenticated;

create or replace function public.customer_device_login(p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
  v_c public.customers%rowtype;
  v_token text;
begin
  if p_secret is null or length(btrim(p_secret)) < 32 then
    raise exception 'DEVICE_SECRET_INVALID' using errcode = '22023';
  end if;

  v_hash := encode(digest(btrim(p_secret), 'sha256'), 'hex');

  select * into v_c from public.customers where device_hash = v_hash;
  if v_c.id is null then
    insert into public.customers (device_hash, name, phone)
    values (v_hash, '', '')
    returning * into v_c;
  end if;

  v_token := encode(gen_random_bytes(18), 'hex');
  insert into public.customer_sessions (token, customer_id, phone_verified)
  values (v_token, v_c.id, true);

  return jsonb_build_object(
    'token', v_token,
    'device_code', public.device_code(v_c.id),
    'customer', jsonb_build_object(
      'id', v_c.id, 'name', v_c.name, 'phone', v_c.phone, 'email', v_c.email));
end $$;
grant execute on function public.customer_device_login(text) to anon, authenticated;

-- كل أبواب الدخول التانية مقفولة
create or replace function public.customer_start(p_phone text, p_name text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  raise exception 'DEVICE_ACCOUNT_ONLY' using errcode = '42501';
end $$;
grant execute on function public.customer_start(text, text) to anon, authenticated;

drop function if exists public.customer_login_google();

-- ---------------------------------------------------------------------------
-- 2) النقاط على الحساب
-- ---------------------------------------------------------------------------
alter table public.points_ledger add column if not exists customer_id uuid;
create index if not exists points_ledger_customer_idx on public.points_ledger (customer_id, created_at desc);

-- رصيد حساب معيّن
create or replace function public.points_balance_for(p_customer uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(delta), 0)::int from public.points_ledger where customer_id = p_customer;
$$;
revoke all on function public.points_balance_for(uuid) from anon, authenticated;

-- قبل إضافة الطلب: الرصيد من الحساب، والخصم محسوب في السيرفر
create or replace function public.apply_order_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_bal int; v_cap int;
begin
  new.points_used := greatest(0, coalesce(new.points_used, 0));
  if new.points_used > 0 then
    if new.customer_id is null then
      raise exception 'NOT_ENOUGH_POINTS';
    end if;
    v_bal := public.points_balance_for(new.customer_id);
    if v_bal < new.points_used then
      raise exception 'NOT_ENOUGH_POINTS';
    end if;
    v_cap := floor(greatest(0, coalesce(new.subtotal, 0)) / 2);
    if new.points_used > v_cap then new.points_used := v_cap; end if;
    new.discount := new.points_used;
  else
    new.discount := 0;
  end if;
  new.total := greatest(0, coalesce(new.subtotal, 0) + coalesce(new.delivery_fee, 0) - new.discount);
  return new;
end $$;

-- تسجيل خصم النقاط
create or replace function public.log_order_points_use()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.points_used > 0 and new.customer_id is not null then
    insert into public.points_ledger(customer_phone, customer_id, order_id, delta, reason, note)
    values (public.points_phone(new.customer_phone), new.customer_id, new.id, -new.points_used, 'redeem',
            'خصم على الطلب #' || coalesce(new.code, ''))
    on conflict (order_id, reason) do nothing;
  end if;
  return new;
end $$;

-- كسب عند التسليم ورد عند الرفض أو الإلغاء
create or replace function public.on_order_status_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_earn int;
begin
  if new.customer_id is null then return new; end if;
  if new.status = 'delivered' and coalesce(old.status, '') <> 'delivered' then
    v_earn := floor(greatest(0, coalesce(new.subtotal, 0)) / 10);
    if v_earn > 0 then
      insert into public.points_ledger(customer_phone, customer_id, order_id, delta, reason, note)
      values (public.points_phone(new.customer_phone), new.customer_id, new.id, v_earn, 'earn',
              'نقاط الطلب #' || coalesce(new.code, ''))
      on conflict (order_id, reason) do nothing;
    end if;
  end if;
  if new.status in ('rejected', 'canceled')
     and coalesce(old.status, '') not in ('rejected', 'canceled')
     and new.points_used > 0 then
    insert into public.points_ledger(customer_phone, customer_id, order_id, delta, reason, note)
    values (public.points_phone(new.customer_phone), new.customer_id, new.id, new.points_used, 'refund',
            'رد نقاط الطلب #' || coalesce(new.code, ''))
    on conflict (order_id, reason) do nothing;
  end if;
  return new;
end $$;

-- العميل يشوف نقاطه هو بس
create or replace function public.customer_points(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c public.customers; v_bal int; v_hist jsonb;
begin
  select c.* into v_c
    from public.customer_sessions s join public.customers c on c.id = s.customer_id
   where s.token = p_token;
  if v_c.id is null then raise exception 'SESSION_INVALID'; end if;

  select coalesce(sum(delta), 0)::int into v_bal
    from public.points_ledger where customer_id = v_c.id;
  select coalesce(jsonb_agg(jsonb_build_object(
            'delta', l.delta, 'reason', l.reason, 'note', l.note,
            'created_at', l.created_at, 'order_code', o.code) order by l.created_at desc), '[]'::jsonb)
    into v_hist
    from public.points_ledger l left join public.orders o on o.id = l.order_id
   where l.customer_id = v_c.id;

  return jsonb_build_object(
    'balance', v_bal,
    'history', v_hist,
    'rules', jsonb_build_object('per_amount', 10, 'point_value', 1, 'min_redeem', 5, 'max_share', 0.5));
end $$;
grant execute on function public.customer_points(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) لوحة الإدارة: قائمة العملاء بكود الجهاز
-- ---------------------------------------------------------------------------
create or replace function public.panel_customers()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  select jsonb_build_object(
    'total', (select count(*) from public.customers where merged_into is null),
    'today', (select count(*) from public.customers
               where merged_into is null
                 and (created_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date),
    'month', (select count(*) from public.customers
               where merged_into is null
                 and date_trunc('month', created_at at time zone 'Africa/Cairo') = date_trunc('month', now() at time zone 'Africa/Cairo')),
    'list', coalesce((
      select jsonb_agg(jsonb_build_object(
              'id', c.id, 'name', c.name, 'phone', c.phone,
              'code', public.device_code(c.id),
              'points', coalesce((select sum(delta) from public.points_ledger l where l.customer_id = c.id), 0),
              'created_at', c.created_at, 'orders', coalesce(o.cnt, 0), 'spent', coalesce(o.total, 0))
              order by c.created_at desc)
        from public.customers c
        left join (select customer_id, count(*) as cnt, sum(total) as total
                     from public.orders where status in ('new','accepted','on_the_way','delivered') and customer_id is not null
                    group by 1) o on o.customer_id = c.id
       where c.merged_into is null), '[]'::jsonb)
  ) into v;
  return v;
end $$;
grant execute on function public.panel_customers() to authenticated;

-- بحث بالرقم أو بكود الجهاز
create or replace function public.panel_customer_find(p_query text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_q text; v_digits text;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  v_q := upper(btrim(coalesce(p_query, '')));
  v_digits := regexp_replace(coalesce(p_query, ''), '[^0-9]', '', 'g');

  return jsonb_build_object('list', coalesce((
    select jsonb_agg(jsonb_build_object(
            'id', c.id, 'name', c.name, 'phone', c.phone, 'code', public.device_code(c.id),
            'points', coalesce((select sum(delta) from public.points_ledger l where l.customer_id = c.id), 0),
            'orders', coalesce((select count(*) from public.orders o where o.customer_id = c.id), 0),
            'created_at', c.created_at))
      from public.customers c
     where c.merged_into is null
       and ( (v_digits <> '' and regexp_replace(coalesce(c.phone,''), '[^0-9]', '', 'g') like '%' || v_digits || '%')
             or (v_q <> '' and public.device_code(c.id) = v_q)
             or (v_q <> '' and upper(coalesce(c.name,'')) like '%' || v_q || '%') )
     order by c.created_at desc
     limit 20), '[]'::jsonb));
end $$;
grant execute on function public.panel_customer_find(text) to authenticated;

-- نقل حساب قديم على جهاز جديد: الطلبات والنقاط والعناوين تروح للجهاز الجديد
create or replace function public.panel_customer_move(p_from uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_to uuid; v_orders int; v_points int; v_addr int;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;

  select id into v_to from public.customers
   where merged_into is null and public.device_code(id) = upper(btrim(coalesce(p_code, '')));
  if v_to is null then raise exception 'DEVICE_NOT_FOUND'; end if;
  if v_to = p_from then raise exception 'SAME_DEVICE'; end if;
  if not exists (select 1 from public.customers where id = p_from and merged_into is null) then
    raise exception 'CUSTOMER_NOT_FOUND';
  end if;

  update public.orders set customer_id = v_to where customer_id = p_from;
  get diagnostics v_orders = row_count;
  update public.points_ledger set customer_id = v_to where customer_id = p_from;
  get diagnostics v_points = row_count;
  update public.addresses set customer_id = v_to where customer_id = p_from;
  get diagnostics v_addr = row_count;

  delete from public.customer_sessions where customer_id = p_from;
  update public.customers set device_hash = null, merged_into = v_to where id = p_from;

  return jsonb_build_object('ok', true, 'to', v_to, 'to_code', public.device_code(v_to),
                            'orders', v_orders, 'points_rows', v_points, 'addresses', v_addr);
end $$;
grant execute on function public.panel_customer_move(uuid, text) to authenticated;
