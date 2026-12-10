-- ==========================================================================
-- Alex Food — الطلبات المجدولة
-- العميل يقدر يحدد وقت توصيل في المستقبل (من ٤٥ دقيقة لحد ٧ أيام).
-- شغّل الملف ده مرة واحدة في محرر SQL في Supabase (آمن لو اتعاد تشغيله).
-- ==========================================================================

alter table public.orders add column if not exists scheduled_for timestamptz;
create index if not exists orders_scheduled_idx on public.orders (scheduled_for)
  where scheduled_for is not null;

-- الحماية: مفيش وقت في الماضي ولا أبعد من أسبوع
create or replace function public.guard_order_schedule()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.scheduled_for is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.scheduled_for is not distinct from old.scheduled_for then
    return new;  -- نفس الموعد، مفيش تغيير
  end if;
  if new.scheduled_for < now() + interval '30 minutes' then
    raise exception 'SCHEDULE_TOO_SOON' using errcode = '22007';
  end if;
  if new.scheduled_for > now() + interval '8 days' then
    raise exception 'SCHEDULE_TOO_FAR' using errcode = '22007';
  end if;
  return new;
end $$;

drop trigger if exists orders_schedule_guard on public.orders;
create trigger orders_schedule_guard before insert or update on public.orders
  for each row execute function public.guard_order_schedule();

-- عدد الطلبات المجدولة الجاية (للّوحة)
create or replace function public.panel_scheduled_count()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select jsonb_build_object(
    'upcoming', count(*) filter (where o.scheduled_for is not null and o.status in ('new','accepted','on_the_way')),
    'next_at', min(o.scheduled_for) filter (where o.scheduled_for is not null and o.status in ('new','accepted','on_the_way'))
  ) into v
  from public.orders o
  where (public.is_platform_admin()
         or o.restaurant_id in (select id from public.restaurants where owner_id = auth.uid()));
  return coalesce(v, '{}'::jsonb);
end $$;

grant execute on function public.panel_scheduled_count() to authenticated;
