-- ===== نقل حساب عميل من تطبيق المطعم =====================================
-- العميل اللي غيّر موبايله أو مسح التطبيق بيقرا كود الجهاز الجديد من «حسابي»،
-- وصاحب المطعم بيكتب الكود ده وينقل عليه طلبات العميل ونقاطه وعناوينه.
-- صاحب المطعم يقدر ينقل عميل عنده طلبات في مطعمه بس.
-- حساب المنصة (panel_customer_move) لسه بينقل أي عميل.

-- كود الجهاز يظهر لصاحب المطعم في قايمة العملاء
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
              'code', public.device_code(c.id),
              'created_at', c.created_at, 'orders', coalesce(o.cnt, 0), 'spent', coalesce(o.total, 0), 'points', 0)
              order by c.created_at desc)
        from public.customers c
        join (select customer_id, count(*) as cnt, sum(total) as total
                from public.orders
               where restaurant_id = v_r and customer_id is not null
                 and status in ('new','accepted','on_the_way','delivered')
               group by 1) o on o.customer_id = c.id
       where c.merged_into is null), '[]'::jsonb)
  ) into v;
  return v;
end $$;
grant execute on function public.owner_customers() to authenticated;
revoke execute on function public.owner_customers() from anon;

create or replace function public.owner_customer_move(p_from uuid, p_code text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_r text := public.owner_scope(); v_to uuid; v_orders int; v_points int; v_addr int;
begin
  if p_from is null then raise exception 'CUSTOMER_NOT_FOUND'; end if;

  -- العميل لازم يكون من عملاء المطعم ده فعلاً
  if not exists (select 1 from public.orders where customer_id = p_from and restaurant_id = v_r) then
    raise exception 'CUSTOMER_NOT_FOUND';
  end if;
  if not exists (select 1 from public.customers where id = p_from and merged_into is null) then
    raise exception 'CUSTOMER_NOT_FOUND';
  end if;

  select id into v_to from public.customers
   where merged_into is null and public.device_code(id) = upper(btrim(coalesce(p_code, '')));
  if v_to is null then raise exception 'DEVICE_NOT_FOUND'; end if;
  if v_to = p_from then raise exception 'SAME_DEVICE'; end if;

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
grant execute on function public.owner_customer_move(uuid, text) to authenticated;
revoke execute on function public.owner_customer_move(uuid, text) from anon;
