-- ============================================================
-- ربط صاحب المطعم بالإيميل بدل الكود
-- 1) الأدمن بيكتب إيميل صاحب المطعم على صفحة المطعم.
-- 2) لو فيه حساب بالإيميل ده، بيتربط فورًا.
-- 3) لو مفيش، أول حساب يتعمل بالإيميل ده بيتربط لوحده.
-- 4) الأدمن يقدر يعمل الحساب بنفسه (إيميل + باسورد) ويسلمه لصاحبه.
-- 5) فك الربط من نفس الصفحة.
-- ============================================================

alter table public.restaurants add column if not exists owner_email text;

create unique index if not exists restaurants_owner_email_key
  on public.restaurants (lower(owner_email))
  where owner_email is not null;

-- ---------- الأدمن: حفظ إيميل صاحب المطعم + ربط فوري لو الحساب موجود ----------
create or replace function public.panel_set_owner_email(p_restaurant text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_uid uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not exists (select 1 from public.restaurants where id = p_restaurant) then
    raise exception 'RESTAURANT_NOT_FOUND' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'EMAIL_INVALID' using errcode = '22023';
  end if;
  if v_email is not null and exists (
    select 1 from public.restaurants
     where lower(owner_email) = v_email and id <> p_restaurant
  ) then
    raise exception 'EMAIL_USED' using errcode = '22023';
  end if;

  if v_email is null then
    update public.restaurants set owner_email = null, owner_id = null where id = p_restaurant;
    return jsonb_build_object('ok', true, 'linked', false, 'email', null);
  end if;

  select u.id into v_uid from auth.users u where lower(u.email) = v_email order by u.created_at limit 1;

  update public.restaurants
     set owner_email = v_email,
         owner_id = v_uid
   where id = p_restaurant;

  return jsonb_build_object('ok', true, 'linked', v_uid is not null, 'email', v_email);
end;
$$;

-- ---------- أول حساب بالإيميل ده بيتربط لوحده ----------
create or replace function public.af_link_owner_by_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is not null then
    update public.restaurants r
       set owner_id = new.id
     where lower(r.owner_email) = lower(new.email)
       and (r.owner_id is null or r.owner_id <> new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists af_link_owner_by_email on auth.users;
create trigger af_link_owner_by_email
  after insert or update of email on auth.users
  for each row execute function public.af_link_owner_by_email();

-- ---------- الأدمن: عمل حساب صاحب المطعم بإيميل وباسورد ----------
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
  if exists (
    select 1 from public.restaurants
     where lower(owner_email) = v_email and id <> p_restaurant
  ) then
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
    raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(v_pass, extensions.gen_salt('bf')),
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

  return jsonb_build_object('ok', true, 'existing', false, 'user_id', v_id);
end;
$$;

-- ---------- الأدمن: فك الربط (بيمسح الإيميل كمان) ----------
create or replace function public.panel_owner_unlink(p_restaurant text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.restaurants set owner_id = null, owner_email = null where id = p_restaurant;
  delete from public.restaurant_owner_codes where restaurant_id = p_restaurant;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- الكود القديم بيتقفل خلاص ----------
revoke execute on function public.panel_owner_code(text)       from authenticated, anon;
revoke execute on function public.panel_owner_code_clear(text) from authenticated, anon;
revoke execute on function public.owner_claim(text)            from authenticated, anon;

-- ---------- الصلاحيات ----------
grant execute on function public.panel_set_owner_email(text, text)          to authenticated;
grant execute on function public.panel_create_owner(text, text, text)       to authenticated;
grant execute on function public.panel_owner_unlink(text)                   to authenticated;

revoke execute on function public.panel_set_owner_email(text, text)         from anon;
revoke execute on function public.panel_create_owner(text, text, text)      from anon;

-- ---------- صاحب المطعم مايقدرش يغيّر إيميله ولا يربط نفسه ----------
create or replace function public.guard_restaurant_owner_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;
  if public.is_platform_admin() then return new; end if;
  if coalesce(current_setting('af.owner_claim', true), '') = '1' then return new; end if;

  if old.owner_id is distinct from auth.uid() then
    raise exception 'NOT_YOUR_RESTAURANT' using errcode = '42501';
  end if;

  if (new.name, new.cuisine, new.cuisine_label, new.area, new.cover, new.rating,
      new.delivery_time, new.delivery_fee, new.min_order, new.free_delivery_over,
      new.whatsapp_number, new.phone_number, new.tag, new.sort_order, new.owner_id,
      new.owner_email,
      new.delivery_areas, new.area_fees, new.commission_rate, new.created_at)
     is distinct from
     (old.name, old.cuisine, old.cuisine_label, old.area, old.cover, old.rating,
      old.delivery_time, old.delivery_fee, old.min_order, old.free_delivery_over,
      old.whatsapp_number, old.phone_number, old.tag, old.sort_order, old.owner_id,
      old.owner_email,
      old.delivery_areas, old.area_fees, old.commission_rate, old.created_at)
  then
    raise exception 'OWNER_FIELD_NOT_ALLOWED' using errcode = '42501';
  end if;

  return new;
end $$;
