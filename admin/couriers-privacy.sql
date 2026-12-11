-- ==========================================================================
-- Alex Food — خصوصية بيانات العميل في بول المناديب
-- شغّل الملف ده مرة واحدة بعد couriers.sql (آمن لو اتعاد تشغيله).
--
-- القاعدة: الطلب اللي لسه ماتقبلش مابيعرضش اسم العميل ولا رقمه ولا عنوانه.
-- المندوب بيشوف بس اللي يساعده يقرر: المطعم، المنطقة، رسوم التوصيل، الإجمالي،
-- وقت الطلب، والأصناف. بيانات العميل كاملة (اسم/موبايل/عنوان/ملاحظات) بتظهر
-- بس للمندوب اللي قبِل الطلب، وجوّه «طلباتي».
-- ==========================================================================

create or replace function public.courier_feed()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_me public.couriers%rowtype;
  v_available jsonb;
  v_mine jsonb;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_me from public.couriers where id = v_uid;
  if v_me.id is null then raise exception 'COURIER_NOT_REGISTERED'; end if;

  -- البول: من غير أي بيانات شخصية للعميل
  select coalesce(jsonb_agg(x order by x.created_at), '[]'::jsonb) into v_available from (
    select o.id, o.code, o.status, o.total, o.delivery_fee, o.created_at, o.courier_requested_at,
           o.area_id,
           r.id as restaurant_id, r.name as restaurant_name, r.area as restaurant_area,
           r.phone_number as restaurant_phone,
           (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'options', i.options)), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id) as items
      from public.orders o
      join public.restaurants r on r.id = o.restaurant_id
     where o.needs_courier
       and o.courier_id is null
       and o.status in ('accepted', 'on_the_way')
       and o.created_at > now() - interval '6 hours'
  ) x;

  -- طلباتي: بيانات كاملة، للمندوب اللي ماسك الطلب بس
  select coalesce(jsonb_agg(y order by y.courier_taken_at desc nulls last), '[]'::jsonb) into v_mine from (
    select o.id, o.code, o.status, o.total, o.delivery_fee, o.address, o.notes,
           o.customer_name, o.customer_phone, o.created_at, o.courier_taken_at, o.delivered_at,
           o.area_id,
           r.id as restaurant_id, r.name as restaurant_name, r.area as restaurant_area,
           r.phone_number as restaurant_phone,
           (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'options', i.options)), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id) as items
      from public.orders o
      join public.restaurants r on r.id = o.restaurant_id
     where o.courier_id = v_uid
       and o.created_at > now() - interval '2 days'
  ) y;

  return jsonb_build_object(
    'courier', jsonb_build_object('name', v_me.name, 'phone', v_me.phone, 'is_available', v_me.is_available),
    'available', v_available,
    'mine', v_mine
  );
end $$;

revoke execute on function public.courier_feed() from anon, public;
grant execute on function public.courier_feed() to authenticated;
