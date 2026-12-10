-- ============================================================
-- حسابات أصحاب المطاعم
-- الأدمن بيطلّع كود للمطعم، وصاحب المطعم بيعمل حسابه بيه مرة واحدة،
-- والكود بيربط الحساب بالمطعم. بعد كده بيشوف طلبات مطعمه بس.
-- ============================================================

create table if not exists public.restaurant_owner_codes (
  restaurant_id text primary key references public.restaurants(id) on delete cascade,
  code          text not null,
  created_at    timestamptz not null default now()
);

alter table public.restaurant_owner_codes enable row level security;
-- من غير أي policy: الجدول ده مش بيتقرأ من المتصفح، الدوال بس اللي بتلمسه.

create unique index if not exists restaurant_owner_codes_code_key
  on public.restaurant_owner_codes (upper(code));

-- ---------- الأدمن: توليد كود دخول ----------
create or replace function public.panel_owner_code(p_restaurant text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  if not public.is_platform_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not exists (select 1 from public.restaurants where id = p_restaurant) then
    raise exception 'RESTAURANT_NOT_FOUND' using errcode = '22023';
  end if;
  v_code := upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 6));
  insert into public.restaurant_owner_codes (restaurant_id, code)
  values (p_restaurant, v_code)
  on conflict (restaurant_id) do update set code = excluded.code, created_at = now();
  return jsonb_build_object('code', v_code);
end;
$$;

-- ---------- الأدمن: إلغاء الكود ----------
create or replace function public.panel_owner_code_clear(p_restaurant text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  delete from public.restaurant_owner_codes where restaurant_id = p_restaurant;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- الأدمن: فك ربط صاحب المطعم ----------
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
  update public.restaurants set owner_id = null where id = p_restaurant;
  delete from public.restaurant_owner_codes where restaurant_id = p_restaurant;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- صاحب المطعم: ربط الحساب بالكود ----------
create or replace function public.owner_claim(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_rid text;
  v_taken uuid;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_code is null or btrim(p_code) = '' then
    raise exception 'CODE_REQUIRED' using errcode = '22023';
  end if;

  select restaurant_id into v_rid
    from public.restaurant_owner_codes
   where upper(code) = upper(btrim(p_code));

  if v_rid is null then
    raise exception 'CODE_INVALID' using errcode = '22023';
  end if;

  select owner_id into v_taken from public.restaurants where id = v_rid;
  if v_taken is not null and v_taken <> v_uid then
    raise exception 'ALREADY_LINKED' using errcode = '22023';
  end if;

  update public.restaurants set owner_id = v_uid where id = v_rid;
  delete from public.restaurant_owner_codes where restaurant_id = v_rid;

  return jsonb_build_object('ok', true, 'restaurant_id', v_rid);
end;
$$;

-- ---------- صاحب المطعم: مطعمي ----------
create or replace function public.owner_my_restaurant()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object('id', r.id, 'name', r.name)
    from public.restaurants r
   where r.owner_id = auth.uid()
   limit 1;
$$;

grant execute on function public.panel_owner_code(text)       to authenticated;
grant execute on function public.panel_owner_code_clear(text) to authenticated;
grant execute on function public.panel_owner_unlink(text)     to authenticated;
grant execute on function public.owner_claim(text)            to authenticated;
grant execute on function public.owner_my_restaurant()        to authenticated;

revoke execute on function public.panel_owner_code(text)       from anon;
revoke execute on function public.panel_owner_code_clear(text) from anon;
revoke execute on function public.panel_owner_unlink(text)     from anon;
revoke execute on function public.owner_claim(text)            from anon;
revoke execute on function public.owner_my_restaurant()        from anon;
