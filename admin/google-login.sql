-- ==========================================================================
-- Alex Food — دخول العميل بحساب جوجل
-- الحساب بقى هو هوية جوجل (auth.uid)، ورقم الموبايل بقى بيانات توصيل بس.
-- مفيش أي طريق تاني يفتح حساب: الرقم لوحده مش مفتاح لأي طلبات أو نقاط.
-- ==========================================================================

-- ---------------------------------------------------------------------------
-- 1) الحساب: هوية جوجل
-- ---------------------------------------------------------------------------
alter table public.customers add column if not exists auth_id uuid;
alter table public.customers add column if not exists email text;

-- الرقم بقى بيانات توصيل: مش مفتاح ومش فريد
alter table public.customers drop constraint if exists customers_phone_key;
alter table public.customers alter column phone drop not null;

create unique index if not exists customers_auth_id_key on public.customers (auth_id);

-- تنظيف الحسابات القديمة المبنية على الرقم (مفيش طلبات ولا نقاط، فمفيش حاجة بتضيع)
update public.orders set customer_id = null where customer_id is not null;
delete from public.customers;

-- ---------------------------------------------------------------------------
-- 2) الجلسة بتتولد من توكن جوجل متحقق منه بس
-- ---------------------------------------------------------------------------
create or replace function public.customer_login_google()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid;
  v_email text;
  v_name text;
  v_c public.customers%rowtype;
  v_token text;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select u.email,
         coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
                  nullif(btrim(u.raw_user_meta_data->>'name'), ''),
                  '')
    into v_email, v_name
    from auth.users u
   where u.id = v_uid;

  insert into public.customers (auth_id, email, name)
  values (v_uid, v_email, coalesce(v_name, ''))
  on conflict (auth_id) do update
     set email = coalesce(excluded.email, public.customers.email),
         name  = case when public.customers.name = '' then excluded.name else public.customers.name end
  returning * into v_c;

  v_token := encode(gen_random_bytes(18), 'hex');
  insert into public.customer_sessions (token, customer_id, phone_verified)
  values (v_token, v_c.id, true);

  return jsonb_build_object(
    'token', v_token,
    'customer', jsonb_build_object(
      'id', v_c.id, 'name', v_c.name, 'email', v_c.email, 'phone', v_c.phone));
end $$;
revoke all on function public.customer_login_google() from anon;
grant execute on function public.customer_login_google() to authenticated;

-- ---------------------------------------------------------------------------
-- 3) قفل كل طرق الدخول القديمة بالرقم
-- ---------------------------------------------------------------------------
create or replace function public.customer_start(p_phone text, p_name text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'GOOGLE_LOGIN_ONLY' using errcode = '42501';
end $$;
grant execute on function public.customer_start(text, text) to anon, authenticated;

drop function if exists public.customer_verify_code(uuid, text, text);
drop function if exists public.customer_request_code(text);
drop function if exists public.login_code_hash(uuid, text);
drop table if exists public.login_code_test;
drop table if exists public.login_codes;

-- ---------------------------------------------------------------------------
-- 4) بياناتي: الاسم ورقم التوصيل، من غير كود (الرقم مش مفتاح حساب)
-- ---------------------------------------------------------------------------
drop function if exists public.customer_update_profile(text, text, text, uuid, text);
create or replace function public.customer_update_profile(
  p_token text, p_name text default null, p_phone text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cid uuid;
  v_c public.customers%rowtype;
  v_phone text;
begin
  select customer_id into v_cid from public.customer_sessions
   where token = p_token and phone_verified is true;
  if v_cid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if p_name is not null then
    if length(btrim(p_name)) < 2 then
      raise exception 'NAME_INVALID' using errcode = '22023';
    end if;
    update public.customers set name = btrim(p_name) where id = v_cid;
  end if;

  if p_phone is not null and btrim(p_phone) <> '' then
    v_phone := public.norm_phone(p_phone);
    if v_phone ~ '^01[0-9]{9}$' then v_phone := '+20' || substr(v_phone, 2); end if;
    if length(v_phone) < 11 then
      raise exception 'PHONE_INVALID' using errcode = '22023';
    end if;
    update public.customers set phone = v_phone where id = v_cid;
  end if;

  select * into v_c from public.customers where id = v_cid;
  return jsonb_build_object('ok', true, 'customer', jsonb_build_object(
    'id', v_c.id, 'name', v_c.name, 'email', v_c.email, 'phone', v_c.phone));
end $$;
grant execute on function public.customer_update_profile(text, text, text) to anon, authenticated;
