-- ===== «عندي حساب»: نقل حساب العميل على الجهاز الجديد بنفسه ==============
-- العميل بيكتب رقمه + كود الجهاز من «حسابي» على الموبايل القديم،
-- والطلبات والنقاط والعناوين بتتنقل على الجهاز اللي واقف عليه.
-- من غير باسورد ولا SMS: الرقم + الكود هما اللي بيثبتوا إنه صاحب الحساب.

create or replace function public.customer_claim_device(p_code text, p_phone text, p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
  v_from uuid; v_to uuid;
  v_name text; v_phone text;
  v_digits text; v_last9 text;
  v_orders int; v_points int; v_addr int;
begin
  v_digits := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  if left(v_digits, 2) = '20' then v_digits := '0' || substr(v_digits, 3); end if;
  if v_digits !~ '^01[0125][0-9]{8}$' then
    raise exception 'PHONE_INVALID' using errcode = '22023';
  end if;
  v_last9 := right(v_digits, 9);

  if p_secret is null or length(btrim(p_secret)) < 32 then
    raise exception 'DEVICE_SECRET_INVALID' using errcode = '22023';
  end if;
  v_hash := encode(digest(btrim(p_secret), 'sha256'), 'hex');

  -- الحساب القديم: بالكود + آخر 9 أرقام من الموبايل
  select c.id, c.name, c.phone into v_from, v_name, v_phone
    from public.customers c
   where c.merged_into is null
     and public.device_code(c.id) = upper(btrim(coalesce(p_code, '')))
     and right(regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g'), 9) = v_last9
   limit 1;
  if v_from is null then raise exception 'ACCOUNT_NOT_FOUND'; end if;

  -- الجهاز الحالي: موجود أو بيتعمل
  select id into v_to from public.customers where device_hash = v_hash and merged_into is null limit 1;
  if v_to is null then
    insert into public.customers (device_hash, name, phone) values (v_hash, '', '') returning id into v_to;
  end if;
  if v_to = v_from then raise exception 'SAME_DEVICE'; end if;

  perform set_config('af.customer_move', '1', true);

  update public.orders set customer_id = v_to where customer_id = v_from;
  get diagnostics v_orders = row_count;
  update public.points_ledger set customer_id = v_to where customer_id = v_from;
  get diagnostics v_points = row_count;
  update public.addresses set customer_id = v_to where customer_id = v_from;
  get diagnostics v_addr = row_count;

  delete from public.customer_sessions where customer_id = v_from;
  update public.customers set device_hash = null, merged_into = v_to where id = v_from;

  -- الاسم والموبايل يفضلوا على الحساب الجديد
  update public.customers
     set name  = case when btrim(coalesce(name, ''))  = '' then coalesce(v_name, '')  else name  end,
         phone = case when btrim(coalesce(phone, '')) = '' then coalesce(v_phone, '') else phone end
   where id = v_to;

  perform set_config('af.customer_move', '0', true);

  return jsonb_build_object('ok', true, 'orders', v_orders, 'points_rows', v_points, 'addresses', v_addr);
end $$;

grant execute on function public.customer_claim_device(text, text, text) to anon, authenticated;
