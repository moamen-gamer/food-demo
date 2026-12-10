-- ===== صاحب المنصة يعمل كلمة سر جديدة لصاحب مطعم =============================
-- تاب الحساب في تطبيق المطاعم بيقول «صاحب المنصة يقدر يعمللك واحدة جديدة»،
-- وكان مفيش أي زرار في لوحة الإدارة يعمل كده. الدالة دي هي اللي وراه.

create or replace function public.panel_owner_reset_password(p_restaurant text, p_password text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_pw  text;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  if p_restaurant is null or length(trim(p_restaurant)) = 0 then raise exception 'RESTAURANT_REQUIRED'; end if;

  select owner_id into v_uid from public.restaurants where id = p_restaurant;
  if v_uid is null then raise exception 'OWNER_NOT_LINKED'; end if;

  v_pw := nullif(trim(coalesce(p_password, '')), '');
  if v_pw is null then
    v_pw := 'af-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  elsif length(v_pw) < 6 then
    raise exception 'PASSWORD_TOO_SHORT';
  end if;

  update auth.users
     set encrypted_password = extensions.crypt(v_pw, extensions.gen_salt('bf')),
         updated_at = now()
   where id = v_uid;
  if not found then raise exception 'OWNER_NOT_FOUND'; end if;

  return jsonb_build_object('ok', true, 'password', v_pw);
end $$;

grant execute on function public.panel_owner_reset_password(text, text) to authenticated;
