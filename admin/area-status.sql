-- ==========================================================================
-- مناطق التوصيل المتاحة للعملاء (متاح / قريبًا)
-- شغّل الملف ده مرة واحدة في محرر SQL في Supabase.
--
-- الفكرة: قائمة المناطق نفسها في areas.js، والحالة هنا. أي منطقة ملهاش صف
-- هنا (أو صفها active = false) بتظهر للعميل وعليها «قريبًا» ومش بيقدر يختارها.
-- ==========================================================================

create table if not exists public.area_status (
  area_id text primary key,
  active boolean not null default false,
  updated_at timestamptz not null default now()
);

-- الموقع بيقرا الحالة من غير تسجيل دخول، والكتابة من اللوحة بس
alter table public.area_status enable row level security;

drop policy if exists area_status_public_read on public.area_status;
create policy area_status_public_read on public.area_status
  for select using (true);

grant select on public.area_status to anon, authenticated;
revoke insert, update, delete on public.area_status from anon, authenticated;

-- البداية: المراغي وضواحيها بس مفتوحة
insert into public.area_status (area_id, active)
values ('maraghi', true)
on conflict (area_id) do update set active = excluded.active, updated_at = now();

-- فتح/قفل منطقة من اللوحة (أدمن بس)
create or replace function public.panel_set_area_active(p_area text, p_active boolean)
returns public.area_status
language plpgsql
security definer
set search_path = public
as $$
declare v_row public.area_status;
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_area is null or length(trim(p_area)) = 0 then
    raise exception 'bad area';
  end if;
  insert into public.area_status (area_id, active, updated_at)
  values (trim(p_area), coalesce(p_active, false), now())
  on conflict (area_id) do update
    set active = excluded.active, updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;

grant execute on function public.panel_set_area_active(text, boolean) to authenticated;

-- الطلب بقى بيحمل المنطقة، والسيرفر بيرفض أي منطقة مش متاحة
alter table public.orders add column if not exists area_id text;

create or replace function public.orders_check_area_active()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.area_id is not null and length(trim(new.area_id)) > 0 then
    if not exists (select 1 from public.area_status s where s.area_id = new.area_id and s.active) then
      raise exception 'AREA_NOT_ACTIVE' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_check_area_active on public.orders;
create trigger orders_check_area_active
  before insert on public.orders
  for each row execute function public.orders_check_area_active();
