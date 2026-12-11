-- ===== حساب المالك لازم يقدر يدخل =========================================
-- الكتابة المباشرة في auth.users كانت بتعمل حساب ناقص أعمدة التوكنز،
-- و GoTrue بيرفض تسجيل الدخول بعدها بـ «Database error querying schema».
-- هنا الإنشاء بيكتب نفس الأعمدة اللي الحسابات الشغالة فيها.

create or replace function public.panel_create_owner(p_restaurant text, p_email text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_pass  text := coalesce(p_password, '');
  v_id    uuid;
  v_old   uuid;
  v_inst  uuid := (select instance_id from auth.users where id = '10a0af9b-6fe5-4446-93ce-16f2322533ff');
begin
  if not public.is_platform_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not exists (select 1 from public.restaurants where id = p_restaurant) then
    raise exception 'RESTAURANT_NOT_FOUND' using errcode = '22023';
  end if;
  if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'EMAIL_INVALID' using errcode = '22023';
  end if;
  if length(v_pass) < 6 then
    raise exception 'PASSWORD_SHORT' using errcode = '22023';
  end if;
  if exists (select 1 from public.restaurants where lower(owner_email) = v_email and id <> p_restaurant) then
    raise exception 'EMAIL_USED' using errcode = '22023';
  end if;

  select u.id into v_old from auth.users u where lower(u.email) = v_email order by u.created_at limit 1;

  if v_old is not null then
    update public.restaurants set owner_email = v_email, owner_id = v_old where id = p_restaurant;
    return jsonb_build_object('ok', true, 'existing', true, 'user_id', v_old);
  end if;

  v_id := gen_random_uuid();

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous,
    confirmation_token, recovery_token, email_change, email_change_token_new,
    email_change_token_current, phone_change, phone_change_token
  ) values (
    coalesce(v_inst, '00000000-0000-0000-0000-000000000000'), v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(v_pass, extensions.gen_salt('bf')),
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, false, false,
    '', '', '', '', '', '', ''
  );

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), v_id, v_id::text,
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  update public.restaurants set owner_email = v_email, owner_id = v_id where id = p_restaurant;
  return jsonb_build_object('ok', true, 'email', v_email, 'user_id', v_id);
end $$;
grant execute on function public.panel_create_owner(text, text, text) to authenticated;
revoke execute on function public.panel_create_owner(text, text, text) from anon;

create or replace function public.panel_owner_create_auto(p_restaurant text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_owner uuid;
  v_slug  text;
  v_email text;
  v_pw    text;
  v_id    uuid;
  v_n     int := 0;
  v_inst  uuid := (select instance_id from auth.users where id = '10a0af9b-6fe5-4446-93ce-16f2322533ff');
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;

  select owner_id into v_owner from public.restaurants where id = p_restaurant;
  if not found then raise exception 'RESTAURANT_NOT_FOUND' using errcode = '22023'; end if;
  if v_owner is not null then raise exception 'OWNER_ALREADY_LINKED' using errcode = '22023'; end if;

  v_slug := btrim(lower(regexp_replace(coalesce(p_restaurant, ''), '[^a-zA-Z0-9]+', '-', 'g')), '-');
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
    raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous,
    confirmation_token, recovery_token, email_change, email_change_token_new,
    email_change_token_current, phone_change, phone_change_token
  ) values (
    coalesce(v_inst, '00000000-0000-0000-0000-000000000000'), v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(v_pw, extensions.gen_salt('bf')),
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, false, false,
    '', '', '', '', '', '', ''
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
