-- عناوين العميل المحفوظة تظهر في لوحة التحكم جوه كارت الطلب
create or replace function public.panel_customer_addresses(p_customer_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'customer_id', a.customer_id,
             'label', a.label,
             'area_name', a.area_name,
             'details', a.details,
             'is_default', a.is_default)
           order by a.is_default desc, a.created_at)
      from addresses a
     where a.customer_id = any(p_customer_ids)), '[]'::jsonb);
end $$;

grant execute on function public.panel_customer_addresses(uuid[]) to authenticated;
