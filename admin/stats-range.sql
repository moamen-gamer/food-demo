-- ==========================================================================
-- أرقام الفترة (تاب الأرقام في اللوحة)
-- بيستبدل panel_stats القديم بنسخة بتاخد فترة (من/إلى)، والتواريخ بتوقيت القاهرة.
-- ==========================================================================

drop function if exists public.panel_stats();

create or replace function public.panel_stats(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from date := coalesce(p_from, date_trunc('month', (now() at time zone 'Africa/Cairo'))::date);
  v_to   date := coalesce(p_to, (now() at time zone 'Africa/Cairo')::date);
  v_start timestamptz;
  v_end timestamptz;
  v_res jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_to < v_from then
    raise exception 'bad range';
  end if;

  v_start := (v_from::timestamp at time zone 'Africa/Cairo');
  v_end   := ((v_to + 1)::timestamp at time zone 'Africa/Cairo');

  with o as (
    select * from public.orders
    where status in ('accepted', 'on_the_way', 'delivered')
      and created_at >= v_start
      and created_at < v_end
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'sales', coalesce((select sum(total) from o), 0),
    'count', (select count(*) from o),
    'avg', coalesce((select round(avg(total)) from o), 0),
    'top', coalesce((
      select jsonb_agg(t order by t.qty desc)
      from (
        select oi.name, sum(oi.qty)::int as qty
        from public.order_items oi
        join o on o.id = oi.order_id
        group by oi.name
        order by sum(oi.qty) desc
        limit 8
      ) t
    ), '[]'::jsonb),
    'hours', coalesce((
      select jsonb_agg(h order by h.hour)
      from (
        select extract(hour from (created_at at time zone 'Africa/Cairo'))::int as hour,
               count(*)::int as count
        from o
        group by 1
      ) h
    ), '[]'::jsonb),
    'restaurants', coalesce((
      select jsonb_agg(r order by r.total desc)
      from (
        select w.id, w.name, sum(o.total)::numeric as total, count(*)::int as count
        from o
        join public.restaurants w on w.id = o.restaurant_id
        group by w.id, w.name
      ) r
    ), '[]'::jsonb)
  ) into v_res;

  return v_res;
end;
$$;

revoke all on function public.panel_stats(date, date) from public, anon;
grant execute on function public.panel_stats(date, date) to authenticated;
