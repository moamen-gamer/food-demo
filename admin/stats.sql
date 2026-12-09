-- ===== المرحلة 5: أرقام صاحب المنصة =====
create or replace function public.panel_stats()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_today date; v_month timestamptz;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  v_today := (now() at time zone 'Africa/Cairo')::date;
  v_month := date_trunc('month', now() at time zone 'Africa/Cairo');
  with base as (
    select o.*, (o.created_at at time zone 'Africa/Cairo') as local_ts
      from orders o where o.status in ('new','accepted','delivered')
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
