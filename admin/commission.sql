-- ===== المرحلة 6: حساب العمولة لكل مطعم =====
alter table public.restaurants add column if not exists commission_rate numeric(5,2) not null default 10.00;

create or replace function public.panel_commissions(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  if p_from is null or p_to is null then raise exception 'PERIOD_REQUIRED'; end if;
  if p_to < p_from then raise exception 'PERIOD_INVALID'; end if;
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'totals', jsonb_build_object(
      'orders', (select count(*) from orders
                  where status in ('accepted','on_the_way','delivered')
                    and (created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
      'sales', (select coalesce(sum(subtotal),0) from orders
                 where status in ('accepted','on_the_way','delivered')
                   and (created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
      'commission', (select coalesce(round(sum(o.subtotal * r.commission_rate / 100.0)),0)
                       from orders o join restaurants r on r.id = o.restaurant_id
                      where o.status in ('accepted','on_the_way','delivered')
                        and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to)
    ),
    'restaurants', coalesce((
      select jsonb_agg(row_json order by sales desc, nm)
        from (
          select r.id as rid, r.name as nm,
                 coalesce(r.commission_rate, 10) as rate,
                 count(o.id) as cnt,
                 coalesce(sum(o.subtotal),0) as sales,
                 coalesce(round(sum(o.subtotal * coalesce(r.commission_rate,10) / 100.0)),0) as commission,
                 coalesce(jsonb_agg(jsonb_build_object('code', o.code, 'created_at', o.created_at,
                          'subtotal', o.subtotal, 'status', o.status,
                          'commission', round(o.subtotal * coalesce(r.commission_rate,10) / 100.0)) order by o.created_at desc)
                          filter (where o.id is not null), '[]'::jsonb) as orders_json,
                 jsonb_build_object('id', r.id, 'name', r.name, 'rate', coalesce(r.commission_rate,10),
                   'orders', count(o.id), 'sales', coalesce(sum(o.subtotal),0),
                   'commission', coalesce(round(sum(o.subtotal * coalesce(r.commission_rate,10) / 100.0)),0),
                   'list', coalesce(jsonb_agg(jsonb_build_object('code', o.code, 'created_at', o.created_at,
                          'subtotal', o.subtotal, 'status', o.status,
                          'commission', round(o.subtotal * coalesce(r.commission_rate,10) / 100.0)) order by o.created_at desc)
                          filter (where o.id is not null), '[]'::jsonb)) as row_json
            from restaurants r
            left join orders o on o.restaurant_id = r.id
                 and o.status in ('accepted','on_the_way','delivered')
                 and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
           group by r.id, r.name, r.commission_rate
        ) t
    ), '[]'::jsonb)
  ) into v;
  return v;
end $$;

grant execute on function public.panel_commissions(date, date) to authenticated;

create or replace function public.panel_set_commission_rate(p_id text, p_rate numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  if p_rate is null or p_rate < 0 or p_rate > 100 then raise exception 'RATE_INVALID'; end if;
  update restaurants set commission_rate = round(p_rate, 2) where id = p_id;
  return jsonb_build_object('ok', true, 'rate', round(p_rate, 2));
end $$;

grant execute on function public.panel_set_commission_rate(text, numeric) to authenticated;
