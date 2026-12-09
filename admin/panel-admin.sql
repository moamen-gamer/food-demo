-- ===== قفل لوحة الإدارة على حساب المنصة + تاب العملاء =====
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() = '10a0af9b-6fe5-4446-93ce-16f2322533ff'::uuid, false);
$$;
grant execute on function public.is_platform_admin() to authenticated, anon;

create or replace function public.panel_reviews()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  return coalesce(( select jsonb_agg(jsonb_build_object(
      'id', v.id, 'order_code', o.code, 'restaurant_id', v.restaurant_id, 'restaurant_name', r.name,
      'rating', v.rating, 'comment', v.comment, 'status', v.status, 'created_at', v.created_at,
      'customer_name', o.customer_name) order by v.created_at desc)
    from reviews v left join orders o on o.id = v.order_id
    left join restaurants r on r.id = v.restaurant_id), '[]'::jsonb);
end $$;

create or replace function public.panel_review_status(p_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('published','hidden') then raise exception 'STATUS_INVALID'; end if;
  update reviews set status = p_status where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.panel_customer_addresses(p_customer_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return coalesce(( select jsonb_agg(jsonb_build_object('customer_id', a.customer_id, 'label', a.label,
      'area_name', a.area_name, 'details', a.details, 'is_default', a.is_default)
      order by a.is_default desc, a.created_at)
    from addresses a where a.customer_id = any(p_customer_ids)), '[]'::jsonb);
end $$;

create or replace function public.panel_stats()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_today date; v_month timestamptz;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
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

create or replace function public.panel_customers()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  select jsonb_build_object(
    'total', (select count(*) from customers),
    'today', (select count(*) from customers
               where (created_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date),
    'month', (select count(*) from customers
               where date_trunc('month', created_at at time zone 'Africa/Cairo') = date_trunc('month', now() at time zone 'Africa/Cairo')),
    'list', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
              'created_at', c.created_at, 'orders', coalesce(o.cnt,0), 'spent', coalesce(o.total,0))
              order by c.created_at desc)
        from customers c
        left join (select customer_id, count(*) as cnt, sum(total) as total
                     from orders where status in ('new','accepted','on_the_way','delivered') and customer_id is not null
                    group by 1) o on o.customer_id = c.id), '[]'::jsonb)
  ) into v;
  return v;
end $$;

grant execute on function public.panel_customers() to authenticated;
