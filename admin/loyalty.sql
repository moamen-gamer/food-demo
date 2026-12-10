-- ==========================================================================
-- Alex Food — نقاط الولاء (آمن لو اتعاد تشغيله)
--
-- القواعد:
--   • كل ١٠ جنيه في طلب اتسلّم = نقطة واحدة.
--   • كل نقطة = ١ جنيه خصم على الطلب الجاي.
--   • أقل حاجة تستخدمها ٥ نقاط، وأقصى خصم نص قيمة الأكل في الطلب.
--   • الطلب اللي بيترفض أو يتلغي بترجع نقاطه اللي اتحسبت عليه.
-- كل الحساب في الداتابيز: العميل مش بيعرف يزوّد نقاطه ولا يخصم أكتر من رصيده.
-- ==========================================================================

-- 1) شكل رقم الموبايل زي ما بيتخزن في customers.phone (+20...)
create or replace function public.points_phone(p text)
returns text language sql immutable as $$
  select case when v ~ '^01[0-9]{9}$' then '+20' || substr(v, 2) else v end
    from (select public.norm_phone(p) as v) s;
$$;

-- 2) دفتر النقاط: كل حركة سطر، ومفيش حركة مكررة على نفس الطلب
create table if not exists public.points_ledger (
  id             bigserial primary key,
  customer_phone text not null,
  order_id       uuid not null references public.orders(id) on delete cascade,
  delta          integer not null,
  reason         text not null default 'earn',   -- earn | redeem | refund
  note           text not null default '',
  created_at     timestamptz not null default now()
);

create unique index if not exists points_ledger_order_reason_uidx
  on public.points_ledger (order_id, reason);
create index if not exists points_ledger_phone_idx
  on public.points_ledger (customer_phone, created_at desc);

alter table public.points_ledger enable row level security;
revoke all on public.points_ledger from anon, authenticated;
grant usage, select on sequence public.points_ledger_id_seq to anon, authenticated;

-- 3) رصيد أي رقم (بتتنادى من الداتابيز بس)
create or replace function public.points_balance(p_phone text)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(delta), 0)::int
    from public.points_ledger
   where customer_phone = public.points_phone(p_phone);
$$;
revoke all on function public.points_balance(text) from anon, authenticated;

-- 4) أعمدة النقاط على الطلب
alter table public.orders add column if not exists points_used integer not null default 0;
alter table public.orders add column if not exists discount    integer not null default 0;
alter table public.orders drop constraint if exists orders_points_used_check;
alter table public.orders add constraint orders_points_used_check check (points_used >= 0);
alter table public.orders drop constraint if exists orders_discount_check;
alter table public.orders add constraint orders_discount_check check (discount >= 0);

-- 5) قبل إضافة الطلب: نتأكد من الرصيد، ونحسب الخصم والإجمالي في السيرفر
create or replace function public.apply_order_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_bal int; v_cap int;
begin
  new.points_used := greatest(0, coalesce(new.points_used, 0));
  if new.points_used > 0 then
    v_bal := public.points_balance(new.customer_phone);
    if v_bal < new.points_used then
      raise exception 'NOT_ENOUGH_POINTS';
    end if;
    v_cap := floor(greatest(0, coalesce(new.subtotal, 0)) / 2);
    if new.points_used > v_cap then new.points_used := v_cap; end if;
    new.discount := new.points_used;            -- ١ نقطة = ١ جنيه
  else
    new.discount := 0;
  end if;
  new.total := greatest(0, coalesce(new.subtotal, 0) + coalesce(new.delivery_fee, 0) - new.discount);
  return new;
end $$;

drop trigger if exists orders_points_apply on public.orders;
create trigger orders_points_apply before insert on public.orders
  for each row execute function public.apply_order_points();

-- 6) بعد إضافة الطلب: نسجل خصم النقاط في الدفتر
create or replace function public.log_order_points_use()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.points_used > 0 then
    insert into public.points_ledger(customer_phone, order_id, delta, reason, note)
    values (public.points_phone(new.customer_phone), new.id, -new.points_used, 'redeem',
            'خصم على الطلب #' || coalesce(new.code, ''))
    on conflict (order_id, reason) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists orders_points_use on public.orders;
create trigger orders_points_use after insert on public.orders
  for each row execute function public.log_order_points_use();

-- 7) تغيّر حالة الطلب: كسب عند التسليم، ورد عند الرفض أو الإلغاء
create or replace function public.on_order_status_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_earn int;
begin
  if new.status = 'delivered' and coalesce(old.status, '') <> 'delivered' then
    v_earn := floor(greatest(0, coalesce(new.subtotal, 0)) / 10);
    if v_earn > 0 then
      insert into public.points_ledger(customer_phone, order_id, delta, reason, note)
      values (public.points_phone(new.customer_phone), new.id, v_earn, 'earn',
              'نقاط الطلب #' || coalesce(new.code, ''))
      on conflict (order_id, reason) do nothing;
    end if;
  end if;
  if new.status in ('rejected', 'canceled')
     and coalesce(old.status, '') not in ('rejected', 'canceled')
     and new.points_used > 0 then
    insert into public.points_ledger(customer_phone, order_id, delta, reason, note)
    values (public.points_phone(new.customer_phone), new.id, new.points_used, 'refund',
            'رد نقاط الطلب #' || coalesce(new.code, ''))
    on conflict (order_id, reason) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists orders_points_status on public.orders;
create trigger orders_points_status after update of status on public.orders
  for each row execute function public.on_order_status_points();

-- 8) العميل: رصيده وسجله (بالتوكن بس، مش بالرقم)
create or replace function public.customer_points(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c customers; v_phone text; v_bal int; v_hist jsonb;
begin
  select c.* into v_c
    from public.customer_sessions s join public.customers c on c.id = s.customer_id
   where s.token = p_token;
  if v_c.id is null then raise exception 'SESSION_INVALID'; end if;
  v_phone := public.points_phone(v_c.phone);
  select coalesce(sum(delta), 0)::int into v_bal
    from public.points_ledger where customer_phone = v_phone;
  select coalesce(jsonb_agg(jsonb_build_object(
            'delta', l.delta, 'reason', l.reason, 'note', l.note,
            'created_at', l.created_at, 'order_code', o.code) order by l.created_at desc), '[]'::jsonb)
    into v_hist
    from public.points_ledger l left join public.orders o on o.id = l.order_id
   where l.customer_phone = v_phone;
  return jsonb_build_object(
    'balance', v_bal,
    'history', v_hist,
    'rules', jsonb_build_object('per_amount', 10, 'point_value', 1, 'min_redeem', 5, 'max_share', 0.5));
end $$;
grant execute on function public.customer_points(text) to anon, authenticated;

-- 9) لوحة الإدارة: رصيد النقاط لكل عميل + إجمالي النقاط المتاحة
create or replace function public.panel_customers()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  select jsonb_build_object(
    'total', (select count(*) from public.customers),
    'today', (select count(*) from public.customers
               where (created_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date),
    'month', (select count(*) from public.customers
               where date_trunc('month', created_at at time zone 'Africa/Cairo') = date_trunc('month', now() at time zone 'Africa/Cairo')),
    'points_outstanding', (select coalesce(sum(delta), 0) from public.points_ledger),
    'points_given', (select coalesce(sum(delta), 0) from public.points_ledger where delta > 0),
    'points_spent', (select coalesce(-sum(delta), 0) from public.points_ledger where delta < 0),
    'list', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
              'created_at', c.created_at, 'orders', coalesce(o.cnt, 0), 'spent', coalesce(o.total, 0),
              'points', coalesce(p.bal, 0))
              order by c.created_at desc)
        from public.customers c
        left join (select customer_id, count(*) as cnt, sum(total) as total
                     from public.orders where status in ('new','accepted','on_the_way','delivered') and customer_id is not null
                    group by 1) o on o.customer_id = c.id
        left join (select customer_phone, sum(delta) as bal from public.points_ledger group by 1) p
               on p.customer_phone = c.phone), '[]'::jsonb)
  ) into v;
  return v;
end $$;

grant execute on function public.panel_customers() to authenticated;
