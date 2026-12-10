-- ===== تابات تطبيق المطعم مقصورة على مطعم صاحبه =============================
-- كل دالة هنا بترجع بيانات مطعم واحد بس: مطعم اللي داخل بحسابه.
-- لو الحساب مش مربوط بمطعم، بترفض. حساب المنصة مش بيستخدم الدوال دي أصلاً.

create or replace function public.owner_scope()
returns text
language plpgsql security definer set search_path = public
as $$
declare v text;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select r.id into v from public.restaurants r where r.owner_id = auth.uid() limit 1;
  if v is null then raise exception 'NOT_LINKED' using errcode = '42501'; end if;
  return v;
end $$;

grant execute on function public.owner_scope() to authenticated;

-- الأرقام -------------------------------------------------------------------
create or replace function public.owner_stats(p_from date default null, p_to date default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_r text := public.owner_scope();
  v_from date := coalesce(p_from, date_trunc('month', (now() at time zone 'Africa/Cairo'))::date);
  v_to   date := coalesce(p_to, (now() at time zone 'Africa/Cairo')::date);
  v_start timestamptz := (v_from::timestamp at time zone 'Africa/Cairo');
  v_end   timestamptz := ((v_to + 1)::timestamp at time zone 'Africa/Cairo');
  v_res jsonb;
begin
  if v_to < v_from then raise exception 'bad range'; end if;
  with o as (
    select * from public.orders
     where restaurant_id = v_r
       and status in ('accepted', 'on_the_way', 'delivered')
       and created_at >= v_start and created_at < v_end
  )
  select jsonb_build_object(
    'from', v_from, 'to', v_to,
    'sales', coalesce((select sum(total) from o), 0),
    'count', (select count(*) from o),
    'avg', coalesce((select round(avg(total)) from o), 0),
    'top', coalesce((select jsonb_agg(t order by t.qty desc) from (
        select oi.name, sum(oi.qty)::int as qty
          from public.order_items oi join o on o.id = oi.order_id
         group by oi.name order by sum(oi.qty) desc limit 8) t), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(h order by h.hour) from (
        select extract(hour from (created_at at time zone 'Africa/Cairo'))::int as hour, count(*)::int as count
          from o group by 1) h), '[]'::jsonb),
    'restaurants', coalesce((select jsonb_agg(r) from (
        select w.id, w.name, sum(o.total)::numeric as total, count(*)::int as count
          from o join public.restaurants w on w.id = o.restaurant_id
         group by w.id, w.name) r), '[]'::jsonb)
  ) into v_res;
  return v_res;
end $$;

-- العملاء -------------------------------------------------------------------
create or replace function public.owner_customers()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_r text := public.owner_scope(); v jsonb;
begin
  select jsonb_build_object(
    'total', (select count(distinct o.customer_id) from public.orders o
               where o.restaurant_id = v_r and o.customer_id is not null),
    'today', (select count(distinct o.customer_id) from public.orders o
               where o.restaurant_id = v_r and o.customer_id is not null
                 and (o.created_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date),
    'month', (select count(distinct o.customer_id) from public.orders o
               where o.restaurant_id = v_r and o.customer_id is not null
                 and date_trunc('month', o.created_at at time zone 'Africa/Cairo') = date_trunc('month', now() at time zone 'Africa/Cairo')),
    'points_outstanding', 0, 'points_given', 0, 'points_spent', 0,
    'list', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
              'created_at', c.created_at, 'orders', coalesce(o.cnt, 0), 'spent', coalesce(o.total, 0), 'points', 0)
              order by c.created_at desc)
        from public.customers c
        join (select customer_id, count(*) as cnt, sum(total) as total
                from public.orders
               where restaurant_id = v_r and customer_id is not null
                 and status in ('new','accepted','on_the_way','delivered')
               group by 1) o on o.customer_id = c.id), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- التقييمات -----------------------------------------------------------------
create or replace function public.owner_reviews()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_r text := public.owner_scope(); v jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', v.id, 'order_code', o.code, 'restaurant_id', v.restaurant_id, 'restaurant_name', r.name,
      'rating', v.rating, 'comment', v.comment, 'status', v.status, 'created_at', v.created_at,
      'customer_name', o.customer_name) order by v.created_at desc), '[]'::jsonb)
    into v
    from public.reviews v
    left join public.orders o on o.id = v.order_id
    left join public.restaurants r on r.id = v.restaurant_id
   where v.restaurant_id = v_r;
  return v;
end $$;

-- السجل ---------------------------------------------------------------------
create or replace function public.owner_activity(p_kind text default null, p_limit int default 200)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_r text := public.owner_scope(); v jsonb;
begin
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) into v from (
    select a.id, a.created_at, a.kind, a.restaurant_id, r.name as restaurant_name,
           a.actor_role, a.actor_email, a.entity, a.entity_id, a.summary, a.meta
      from public.activity_log a
      left join public.restaurants r on r.id = a.restaurant_id
     where a.restaurant_id = v_r
       and (p_kind is null or p_kind = '' or a.kind = p_kind)
     order by a.created_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 500))
  ) x;
  return v;
end $$;

-- الحساب (عمولته هو) --------------------------------------------------------
create or replace function public.owner_commissions(p_from date, p_to date)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_r text := public.owner_scope(); v jsonb;
begin
  if p_from is null or p_to is null then raise exception 'PERIOD_REQUIRED'; end if;
  if p_to < p_from then raise exception 'PERIOD_INVALID'; end if;
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'totals', jsonb_build_object(
      'orders', (select count(*) from public.orders o
                  where o.restaurant_id = v_r and o.status in ('accepted','on_the_way','delivered')
                    and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
      'sales', (select coalesce(sum(o.subtotal),0) from public.orders o
                 where o.restaurant_id = v_r and o.status in ('accepted','on_the_way','delivered')
                   and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
      'commission', (select coalesce(round(sum(o.subtotal * r.commission_rate / 100.0)),0)
                       from public.orders o join public.restaurants r on r.id = o.restaurant_id
                      where o.restaurant_id = v_r and o.status in ('accepted','on_the_way','delivered')
                        and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to)
    ),
    'restaurants', coalesce((
      select jsonb_agg(row_json)
        from (
          select jsonb_build_object('id', r.id, 'name', r.name, 'rate', coalesce(r.commission_rate,10),
                   'orders', count(o.id), 'sales', coalesce(sum(o.subtotal),0),
                   'commission', coalesce(round(sum(o.subtotal * coalesce(r.commission_rate,10) / 100.0)),0),
                   'list', coalesce(jsonb_agg(jsonb_build_object('code', o.code, 'created_at', o.created_at,
                          'subtotal', o.subtotal, 'status', o.status,
                          'commission', round(o.subtotal * coalesce(r.commission_rate,10) / 100.0)) order by o.created_at desc)
                          filter (where o.id is not null), '[]'::jsonb)) as row_json
            from public.restaurants r
            left join public.orders o on o.restaurant_id = r.id
                 and o.status in ('accepted','on_the_way','delivered')
                 and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
           where r.id = v_r
           group by r.id, r.name, r.commission_rate
        ) t
    ), '[]'::jsonb)
  ) into v;
  return v;
end $$;

grant execute on function public.owner_stats(date, date)       to authenticated;
grant execute on function public.owner_customers()             to authenticated;
grant execute on function public.owner_reviews()               to authenticated;
grant execute on function public.owner_activity(text, int)     to authenticated;
grant execute on function public.owner_commissions(date, date)  to authenticated;

revoke execute on function public.owner_scope() from anon;
revoke execute on function public.owner_stats(date, date) from anon;
revoke execute on function public.owner_customers() from anon;
revoke execute on function public.owner_reviews() from anon;
revoke execute on function public.owner_activity(text, int) from anon;
revoke execute on function public.owner_commissions(date, date) from anon;
