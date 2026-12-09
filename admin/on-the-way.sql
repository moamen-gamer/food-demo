-- ===== حالة "في الطريق" كحالة مستقلة بين "مقبول" و"تم التسليم" =====
alter table public.orders add column if not exists on_the_way_at timestamptz;

do $$
declare r record;
begin
  for r in select conname from pg_constraint
            where conrelid = 'public.orders'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%status%'
  loop execute format('alter table public.orders drop constraint %I', r.conname); end loop;
end $$;

alter table public.orders add constraint orders_status_check
  check (status in ('new','accepted','on_the_way','delivered','rejected','canceled'));

create or replace function public.customer_fetch(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c customers; v_addrs jsonb; v_orders jsonb;
begin
  select c.* into v_c from customer_sessions s join customers c on c.id = s.customer_id where s.token = p_token;
  if v_c.id is null then raise exception 'SESSION_INVALID'; end if;
  update customer_sessions set last_seen = now() where token = p_token;
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'label',a.label,'area_id',a.area_id,'area_name',a.area_name,'details',a.details,'is_default',a.is_default)
           order by a.is_default desc, a.created_at), '[]'::jsonb) into v_addrs
    from addresses a where a.customer_id = v_c.id;
  select coalesce(jsonb_agg(o order by o.created_at desc), '[]'::jsonb) into v_orders from (
    select ord.id, ord.code, ord.restaurant_id, r.name as restaurant_name, ord.address,
           ord.subtotal, ord.delivery_fee, ord.total, ord.status, ord.created_at,
           ord.accepted_at, ord.on_the_way_at, ord.delivered_at, ord.rejected_at,
           (select jsonb_agg(jsonb_build_object('dish_id', oi.dish_id, 'name', oi.name, 'qty', oi.qty,
                                                'price', oi.price, 'options', oi.options, 'note', oi.note)
                             order by oi.name)
              from order_items oi where oi.order_id = ord.id) as items,
           (select jsonb_build_object('rating', rv.rating, 'comment', rv.comment)
              from reviews rv where rv.order_id = ord.id limit 1) as review
      from orders ord left join restaurants r on r.id = ord.restaurant_id
     where ord.customer_id = v_c.id
     order by ord.created_at desc limit 30) o;
  return jsonb_build_object('customer', jsonb_build_object('id',v_c.id,'phone',v_c.phone,'name',v_c.name),
                            'addresses', v_addrs, 'orders', v_orders);
end $$;

grant execute on function public.customer_fetch(text) to anon, authenticated;

create or replace function public.panel_stats()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_today date; v_month timestamptz;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  v_today := (now() at time zone 'Africa/Cairo')::date;
  v_month := date_trunc('month', now() at time zone 'Africa/Cairo');
  with base as (
    select o.*, (o.created_at at time zone 'Africa/Cairo') as local_ts
      from orders o where o.status in ('new','accepted','on_the_way','delivered')
  ), month as (
    select * from base where date_trunc('month', local_ts) = v_month
  )
  select jsonb_build_object(
    'today', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total),0))
                from base where local_ts::date = v_today),
    'month', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total),0)) from month),
    'avg', (select case when count(*) > 0 then round(sum(total)::numeric / count(*)) else 0 end from month),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'qty', qty)), '[]'::jsonb) from (
              select i.name, sum(i.qty)::int as qty from order_items i join month m on m.id = i.order_id
               group by i.name order by qty desc limit 5) t),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'count', c)), '[]'::jsonb) from (
              select extract(hour from local_ts)::int as h, count(*)::int as c from month
               group by 1 order by c desc limit 5) hh),
    'restaurants', (select coalesce(jsonb_agg(jsonb_build_object('id', rid, 'name', nm, 'count', c, 'total', t)), '[]'::jsonb) from (
              select m.restaurant_id as rid, coalesce(r.name, m.restaurant_id) as nm, count(*)::int as c,
                     coalesce(sum(m.total),0) as t
                from month m left join restaurants r on r.id = m.restaurant_id
               group by 1,2 order by t desc) p)
  ) into v;
  return v;
end $$;

grant execute on function public.panel_stats() to authenticated;
