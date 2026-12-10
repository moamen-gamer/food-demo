-- إصلاح: أعمدة التوكنز لازم تكون '' مش null عشان GoTrue يقدر يعمل دخول
create or replace function public.panel_create_owner(p_restaurant text, p_email text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_pass  text := coalesce(p_password, '');
  v_id    uuid;
  v_old   uuid;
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
    update auth.users
       set encrypted_password = extensions.crypt(v_pass, extensions.gen_salt('bf')),
           email_confirmed_at = coalesce(email_confirmed_at, now()),
           confirmation_token = coalesce(confirmation_token, ''),
           recovery_token = coalesce(recovery_token, ''),
           email_change = coalesce(email_change, ''),
           email_change_token_new = coalesce(email_change_token_new, ''),
           email_change_token_current = coalesce(email_change_token_current, ''),
           updated_at = now()
     where id = v_old;
    update public.restaurants set owner_email = v_email, owner_id = v_old where id = p_restaurant;
    return jsonb_build_object('ok', true, 'existing', true, 'user_id', v_old);
  end if;

  v_id := gen_random_uuid();

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current,
    raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(v_pass, extensions.gen_salt('bf')),
    now(), now(), now(),
    '', '', '', '', '',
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

  return jsonb_build_object('ok', true, 'existing', false, 'user_id', v_id);
end;
$$;

grant execute on function public.panel_create_owner(text, text, text) to authenticated;
revoke execute on function public.panel_create_owner(text, text, text) from anon;

-- إصلاح حساب الاختبار اللي اتعمل قبل كده
update auth.users
   set confirmation_token = coalesce(confirmation_token, ''),
       recovery_token = coalesce(recovery_token, ''),
       email_change = coalesce(email_change, ''),
       email_change_token_new = coalesce(email_change_token_new, ''),
       email_change_token_current = coalesce(email_change_token_current, ''),
       email_confirmed_at = coalesce(email_confirmed_at, now()),
       updated_at = now()
 where email in ('grill.owner@alexfood-demo.com');

select u.email, u.confirmation_token is null as tok_null, u.email_confirmed_at is not null as confirmed,
       (select count(*) from auth.identities i where i.user_id = u.id) as ids
  from auth.users u where u.email = 'grill.owner@alexfood-demo.com';
