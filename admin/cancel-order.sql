-- ==========================================================================
-- Alex Food — العميل يلغي طلبه بنفسه
-- مسموح بس وهو لسه «بانتظار التأكيد» (new). أول ما المطعم يقبل، الإلغاء بيتقفل.
-- ==========================================================================

alter table public.orders add column if not exists canceled_at timestamptz;

create or replace function public.customer_cancel_order(p_token text, p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cid uuid;
  v_order public.orders%rowtype;
begin
  select customer_id into v_cid from public.customer_sessions where token = p_token;
  if v_cid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = '22023';
  end if;

  if v_order.customer_id is distinct from v_cid then
    raise exception 'NOT_YOURS' using errcode = '42501';
  end if;

  if v_order.status = 'canceled' then
    return jsonb_build_object('ok', true, 'status', 'canceled');
  end if;

  if v_order.status <> 'new' then
    raise exception 'CANNOT_CANCEL' using errcode = '22023';
  end if;

  update public.orders
     set status = 'canceled',
         canceled_at = now(),
         updated_at = now()
   where id = p_order_id;

  return jsonb_build_object('ok', true, 'status', 'canceled');
end;
$$;

grant execute on function public.customer_cancel_order(text, uuid) to anon, authenticated;
