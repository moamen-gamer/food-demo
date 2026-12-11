-- ==========================================================================
-- Alex Food — إنشاء حساب صاحب مطعم بضغطة واحدة من لوحة المنصة
-- شغّل الملف ده مرة واحدة بعد owner-email.sql و owner-password-reset.sql
-- (آمن لو اتعاد تشغيله).
--
-- الدالة بتولّد إيميل من سلاج المطعم (owner-<slug>@alexfood.app) وباسورد
-- قوي مقروء، وتعمل الحساب وتربطه بالمطعم، وترجّعهم مرة واحدة للأدمن.
-- الباسورد مش بيتخزن نص صريح في أي مكان — بس هاش bcrypt جوه auth.users.
-- ==========================================================================

-- باسورد مقروء: ١٢ حرف من حروف من غير المتشابهات، مقسّمين ٣ مجموعات
create or replace function public.af_readable_password()
returns text language plpgsql volatile as $$
declare
  v_alpha text := 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_out text := '';
  i int;
begin
  for i in 1..12 loop
    v_out := v_out || substr(v_alpha, 1 + floor(random() * length(v_alpha))::int, 1);
    if i % 4 = 0 and i < 12 then v_out := v_out || '-'; end if;
  end loop;
  return v_out;
end $$;

revoke execute on function public.af_readable_password() from anon, authenticated;

-- إنشاء حساب مالك جديد لمطعم من غير حساب
create or replace function public.panel_owner_create_auto(p_restaurant text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_slug  text;
  v_email text;
  v_pw    text;
  v_id    uuid;
  v_n     int := 0;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;

  select owner_id into v_owner from public.restaurants where id = p_restaurant;
  if not found then raise exception 'RESTAURANT_NOT_FOUND' using errcode = '22023'; end if;
  if v_owner is not null then raise exception 'OWNER_ALREADY_LINKED' using errcode = '22023'; end if;

  v_slug := lower(regexp_replace(coalesce(p_restaurant, ''), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := btrim(v_slug, '-');
  if v_slug = '' then v_slug := 'resto'; end if;

  v_email := 'owner-' || v_slug || '@alexfood.app';
  while exists (select 1 from auth.users u where lower(u.email) = lower(v_email)) loop
    v_n := v_n + 1;
    if v_n > 50 then raise exception 'EMAIL_GENERATION_FAILED' using errcode = '22023'; end if;
    v_email := 'owner-' || v_slug || '-' || v_n::text || '@alexfood.app';
  end loop;

  v_pw := public.af_readable_password();
  v_id := gen_random_uuid();

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(v_pw, extensions.gen_salt('bf')),
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, false, false
  );

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), v_id, v_id::text,
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  update public.restaurants set owner_email = v_email, owner_id = v_id where id = p_restaurant;

  return jsonb_build_object('ok', true, 'email', v_email, 'password', v_pw, 'user_id', v_id);
end $$;

grant execute on function public.panel_owner_create_auto(text) to authenticated;
revoke execute on function public.panel_owner_create_auto(text) from anon;

-- إعادة تعيين الباسورد: باسورد مقروء جديد لو مفيش واحد متحدد
create or replace function public.panel_owner_reset_password(p_restaurant text, p_password text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid;
  v_email text;
  v_pw    text;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_restaurant is null or length(btrim(p_restaurant)) = 0 then raise exception 'RESTAURANT_REQUIRED'; end if;

  select owner_id, owner_email into v_uid, v_email from public.restaurants where id = p_restaurant;
  if v_uid is null then raise exception 'OWNER_NOT_LINKED'; end if;

  v_pw := nullif(btrim(coalesce(p_password, '')), '');
  if v_pw is null then
    v_pw := public.af_readable_password();
  elsif length(v_pw) < 6 then
    raise exception 'PASSWORD_TOO_SHORT';
  end if;

  update auth.users
     set encrypted_password = extensions.crypt(v_pw, extensions.gen_salt('bf')),
         updated_at = now()
   where id = v_uid;
  if not found then raise exception 'OWNER_NOT_FOUND'; end if;

  return jsonb_build_object('ok', true, 'password', v_pw, 'email', v_email);
end $$;

grant execute on function public.panel_owner_reset_password(text, text) to authenticated;
revoke execute on function public.panel_owner_reset_password(text, text) from anon;
