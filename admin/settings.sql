-- ==========================================================================
-- إعدادات المنصة (تاب الإعدادات في اللوحة)
-- شغّل الملف ده مرة واحدة في محرر SQL في Supabase.
-- ==========================================================================

create table if not exists public.platform_settings (
  id integer primary key default 1,
  brand_name text not null default 'Alex Food',
  brand_tagline text not null default 'اطلب من مطاعم إسكندرية',
  support_phone text not null default '',
  whatsapp_number text not null default '',
  support_email text not null default '',
  working_hours text not null default '',
  address text not null default '',
  default_delivery_fee numeric(10,2) not null default 15,
  default_min_order numeric(10,2) not null default 50,
  default_commission_rate numeric(5,2) not null default 10,
  updated_at timestamptz not null default now(),
  constraint platform_settings_single_row check (id = 1)
);

-- صف واحد بس، والقيم الحالية اللي كانت مكتوبة في config.js
insert into public.platform_settings (id, support_phone, whatsapp_number, working_hours, address)
select 1, '01000000000', '201000000000',
       'يوميًا من ١١ صباحًا حتى ١٢ منتصف الليل', 'سموحة، الإسكندرية'
where not exists (select 1 from public.platform_settings where id = 1);

-- الموقع بيقرا الإعدادات من غير تسجيل دخول، والكتابة من اللوحة بس
alter table public.platform_settings enable row level security;

drop policy if exists platform_settings_public_read on public.platform_settings;
create policy platform_settings_public_read on public.platform_settings
  for select using (true);

grant select on public.platform_settings to anon, authenticated;
revoke insert, update, delete on public.platform_settings from anon, authenticated;

-- قراءة الإعدادات للوحة (أدمن بس)
create or replace function public.panel_settings()
returns public.platform_settings
language plpgsql
security definer
set search_path = public
as $$
declare v_row public.platform_settings;
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_row from public.platform_settings where id = 1;
  return v_row;
end;
$$;

-- حفظ الإعدادات (أدمن بس، وبيتحقق من الأرقام)
create or replace function public.panel_save_settings(p_patch jsonb)
returns public.platform_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cur public.platform_settings;
  v_new public.platform_settings;
  v_key text;
  v_allowed text[] := array[
    'brand_name','brand_tagline','support_phone','whatsapp_number','support_email',
    'working_hours','address','default_delivery_fee','default_min_order','default_commission_rate'
  ];
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'bad payload';
  end if;

  for v_key in select jsonb_object_keys(p_patch) loop
    if not (v_key = any(v_allowed)) then
      raise exception 'unknown setting: %', v_key;
    end if;
  end loop;

  select * into v_cur from public.platform_settings where id = 1;
  if not found then
    raise exception 'settings row missing';
  end if;

  select * into v_new from jsonb_populate_record(v_cur, p_patch);

  if length(btrim(coalesce(v_new.brand_name, ''))) = 0 then
    raise exception 'brand name required';
  end if;
  if v_new.default_commission_rate is null or v_new.default_commission_rate < 0 or v_new.default_commission_rate > 100 then
    raise exception 'commission out of range';
  end if;
  if v_new.default_delivery_fee is null or v_new.default_delivery_fee < 0 then
    raise exception 'delivery fee out of range';
  end if;
  if v_new.default_min_order is null or v_new.default_min_order < 0 then
    raise exception 'min order out of range';
  end if;

  update public.platform_settings set
    brand_name = btrim(v_new.brand_name),
    brand_tagline = coalesce(v_new.brand_tagline, ''),
    support_phone = coalesce(v_new.support_phone, ''),
    whatsapp_number = coalesce(v_new.whatsapp_number, ''),
    support_email = coalesce(v_new.support_email, ''),
    working_hours = coalesce(v_new.working_hours, ''),
    address = coalesce(v_new.address, ''),
    default_delivery_fee = v_new.default_delivery_fee,
    default_min_order = v_new.default_min_order,
    default_commission_rate = v_new.default_commission_rate,
    updated_at = now()
  where id = 1
  returning * into v_new;

  return v_new;
end;
$$;

revoke all on function public.panel_settings() from public, anon;
revoke all on function public.panel_save_settings(jsonb) from public, anon;
grant execute on function public.panel_settings() to authenticated;
grant execute on function public.panel_save_settings(jsonb) to authenticated;

select brand_name, support_phone, whatsapp_number, default_delivery_fee, default_min_order, default_commission_rate
from public.platform_settings;
