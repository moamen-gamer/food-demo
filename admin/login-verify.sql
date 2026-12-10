-- ==========================================================================
-- Alex Food — كود تحقق على دخول العميل
-- الحساب لسه مربوط بالرقم، والجلسة لسه بتوكن. الجديد: التوكن مش بيتولد
-- غير بعد كود يتحقق منه السيرفر، والكود بيتخزن مشفّر وعمره 5 دقايق.
-- ==========================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1) جدول الأكواد
-- ---------------------------------------------------------------------------
create table if not exists public.login_codes (
  id          uuid primary key default gen_random_uuid(),
  phone       text not null,
  code_hash   text not null,
  expires_at  timestamptz not null,
  attempts    int  not null default 0,
  consumed_at timestamptz,
  created_at  timestamptz not null default now(),
  sent_via    text not null default 'pending'
);
-- [DEV ONLY] الكود الخام للاختبار — بيتشال قبل الإطلاق
create table if not exists public.login_code_test (
  id uuid primary key,
  phone text not null,
  code text not null,
  created_at timestamptz not null default now()
);
alter table public.login_code_test enable row level security;
revoke all on public.login_code_test from anon, authenticated;

create index if not exists login_codes_phone_idx on public.login_codes (phone, created_at desc);
create index if not exists login_codes_created_idx on public.login_codes (created_at desc);

alter table public.login_codes enable row level security;
revoke all on public.login_codes from anon, authenticated;

-- الكود نفسه مش بيتخزن، بيتخزن هاش مربوط بالـ id فمفيش حد يقدر يقرا الأكواد
create or replace function public.login_code_hash(p_id uuid, p_code text)
returns text language sql immutable set search_path = public, extensions as $$
  select encode(digest(p_id::text || ':' || btrim(p_code), 'sha256'), 'hex');
$$;
revoke all on function public.login_code_hash(uuid, text) from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) طلب كود
--    حدود: 3 أكواد لكل رقم كل 10 دقايق، 10 في اليوم
-- ---------------------------------------------------------------------------
create or replace function public.customer_request_code(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_phone text;
  v_id uuid;
  v_code text;
  v_recent int;
  v_day int;
begin
  v_phone := public.norm_phone(p_phone);
  if v_phone ~ '^01[0-9]{9}$' then v_phone := '+20' || substr(v_phone, 2); end if;
  if v_phone !~ '^\+201[0-9]{9}$' then
    raise exception 'PHONE_INVALID' using errcode = '22023';
  end if;

  select count(*) into v_recent
    from public.login_codes
   where phone = v_phone and created_at > now() - interval '10 minutes';
  if v_recent >= 3 then
    raise exception 'TOO_MANY_REQUESTS' using errcode = '22023';
  end if;

  select count(*) into v_day
    from public.login_codes
   where phone = v_phone and created_at > now() - interval '24 hours';
  if v_day >= 10 then
    raise exception 'TOO_MANY_REQUESTS' using errcode = '22023';
  end if;

  -- أي كود قديم لسه مستخدمش بيتلغي
  update public.login_codes set consumed_at = now()
   where phone = v_phone and consumed_at is null;

  -- تنظيف الأكواد القديمة
  delete from public.login_codes where created_at < now() - interval '2 days';

  v_id := gen_random_uuid();
  v_code := lpad((abs(('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');

  insert into public.login_codes (id, phone, code_hash, expires_at)
  values (v_id, v_phone, public.login_code_hash(v_id, v_code), now() + interval '5 minutes');

  -- [DEV ONLY] الكود الخام بيتحفظ هنا للاختبار بس — بيتشال قبل الإطلاق
  insert into public.login_code_test (id, phone, code, created_at)
  values (v_id, v_phone, v_code, now());

  return jsonb_build_object('challenge', v_id, 'expires_in', 300, 'phone', v_phone);
end $$;
grant execute on function public.customer_request_code(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) التحقق من الكود وإصدار الجلسة
-- ---------------------------------------------------------------------------
create or replace function public.customer_verify_code(p_challenge uuid, p_code text, p_name text default '')
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row public.login_codes;
  v_c public.customers;
  v_token text;
begin
  if p_challenge is null then
    raise exception 'CODE_INVALID' using errcode = '22023';
  end if;

  select * into v_row from public.login_codes where id = p_challenge for update;
  if v_row.id is null or v_row.consumed_at is not null then
    raise exception 'CODE_INVALID' using errcode = '22023';
  end if;
  if v_row.expires_at < now() then
    raise exception 'CODE_EXPIRED' using errcode = '22023';
  end if;
  if v_row.attempts >= 5 then
    raise exception 'CODE_LOCKED' using errcode = '22023';
  end if;
  if public.login_code_hash(v_row.id, coalesce(p_code, '')) <> v_row.code_hash then
    update public.login_codes set attempts = attempts + 1 where id = v_row.id;
    raise exception 'CODE_WRONG' using errcode = '22023';
  end if;

  update public.login_codes set consumed_at = now() where id = v_row.id;

  insert into public.customers (phone, name)
  values (v_row.phone, coalesce(nullif(btrim(coalesce(p_name, '')), ''), ''))
  on conflict (phone) do update
     set name = case when excluded.name <> '' then excluded.name else public.customers.name end
  returning * into v_c;

  v_token := encode(gen_random_bytes(18), 'hex');
  insert into public.customer_sessions (token, customer_id, phone_verified)
  values (v_token, v_c.id, true);

  return jsonb_build_object(
    'token', v_token,
    'customer', jsonb_build_object('id', v_c.id, 'phone', v_c.phone, 'name', v_c.name));
end $$;
grant execute on function public.customer_verify_code(uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4) قفل الباب القديم: customer_start مبقتش تطلع توكن
-- ---------------------------------------------------------------------------
create or replace function public.customer_start(p_phone text, p_name text default '')
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  raise exception 'VERIFY_REQUIRED' using errcode = '42501';
end $$;
grant execute on function public.customer_start(text, text) to anon, authenticated;

-- ومفيش جلسة غير متحقق منها ممكن توجد أصلاً
delete from public.customer_sessions where phone_verified is not true;
alter table public.customer_sessions drop constraint if exists customer_sessions_verified_chk;
alter table public.customer_sessions
  add constraint customer_sessions_verified_chk check (phone_verified is true);

-- ---------------------------------------------------------------------------
-- 5) تغيير رقم الموبايل في «بياناتي» محتاج كود على الرقم الجديد
-- ---------------------------------------------------------------------------
drop function if exists public.customer_update_profile(text, text, text);
create or replace function public.customer_update_profile(
  p_token text, p_name text default null, p_phone text default null,
  p_challenge uuid default null, p_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_cid uuid;
  v_c public.customers%rowtype;
  v_phone text;
  v_taken uuid;
  v_row public.login_codes;
begin
  select customer_id into v_cid from public.customer_sessions
   where token = p_token and phone_verified is true;
  if v_cid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into v_c from public.customers where id = v_cid;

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
    if v_phone <> v_c.phone then
      select id into v_taken from public.customers where phone = v_phone and id <> v_cid;
      if v_taken is not null then
        raise exception 'PHONE_TAKEN' using errcode = '22023';
      end if;

      -- لازم كود متحقق منه على الرقم الجديد
      select * into v_row from public.login_codes where id = p_challenge for update;
      if v_row.id is null
         or v_row.consumed_at is not null
         or v_row.expires_at < now()
         or v_row.attempts >= 5
         or v_row.phone <> v_phone
         or public.login_code_hash(v_row.id, coalesce(p_code, '')) <> v_row.code_hash then
        raise exception 'PHONE_VERIFY_REQUIRED' using errcode = '22023';
      end if;
      update public.login_codes set consumed_at = now() where id = v_row.id;

      -- نفس صف العميل بيتحدّث، فطلباته وعناوينه ومفضلته بتفضل معاه
      update public.customers set phone = v_phone where id = v_cid;
    end if;
  end if;

  select * into v_c from public.customers where id = v_cid;
  return jsonb_build_object('ok', true, 'customer', jsonb_build_object(
    'id', v_c.id, 'phone', v_c.phone, 'name', v_c.name));
end $$;
grant execute on function public.customer_update_profile(text, text, text, uuid, text) to anon, authenticated;
