-- ==========================================================================
-- إعدادات المنصة: لوجو ولون المنصة + تفضيلات تنبيهات الطلبات الجديدة
-- ==========================================================================
alter table public.platform_settings add column if not exists brand_logo_url text not null default '';
alter table public.platform_settings add column if not exists brand_color text not null default '#0EA5E9';
alter table public.platform_settings add column if not exists notify_sound boolean not null default true;
alter table public.platform_settings add column if not exists notify_repeat_seconds integer not null default 60;
alter table public.platform_settings add column if not exists poll_seconds integer not null default 15;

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
    'working_hours','address','default_delivery_fee','default_min_order','default_commission_rate',
    'brand_logo_url','brand_color','notify_sound','notify_repeat_seconds','poll_seconds'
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
    insert into public.platform_settings (id) values (1) returning * into v_cur;
  end if;

  v_new := jsonb_populate_record(v_cur, p_patch);
  v_new.id := 1;
  v_new.updated_at := now();
  update public.platform_settings set
    brand_name = v_new.brand_name,
    brand_tagline = v_new.brand_tagline,
    support_phone = v_new.support_phone,
    whatsapp_number = v_new.whatsapp_number,
    support_email = v_new.support_email,
    working_hours = v_new.working_hours,
    address = v_new.address,
    default_delivery_fee = v_new.default_delivery_fee,
    default_min_order = v_new.default_min_order,
    default_commission_rate = v_new.default_commission_rate,
    brand_logo_url = v_new.brand_logo_url,
    brand_color = v_new.brand_color,
    notify_sound = v_new.notify_sound,
    notify_repeat_seconds = v_new.notify_repeat_seconds,
    poll_seconds = v_new.poll_seconds,
    updated_at = now()
  where id = 1;
  return v_new;
end;
$$;
