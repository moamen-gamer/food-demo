-- ===== إشعارات الموبايل (Web Push) =====================================
-- كل صف = متصفح/جهاز واحد مسجّل لصاحب مطعم. الصف مربوط بالمطعم، مش بالحساب،
-- عشان الإشعار يروح للمطعم الصح حتى لو صاحبه غيّر جهازه.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fail_count int not null default 0
);

create index if not exists push_subscriptions_restaurant_idx
  on public.push_subscriptions (restaurant_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "owner read own push" on public.push_subscriptions;
create policy "owner read own push" on public.push_subscriptions
  for select to authenticated
  using (restaurant_id in (select id from public.restaurants where owner_id = auth.uid()));

drop policy if exists "owner insert own push" on public.push_subscriptions;
create policy "owner insert own push" on public.push_subscriptions
  for insert to authenticated
  with check (restaurant_id in (select id from public.restaurants where owner_id = auth.uid()));

drop policy if exists "owner update own push" on public.push_subscriptions;
create policy "owner update own push" on public.push_subscriptions
  for update to authenticated
  using (restaurant_id in (select id from public.restaurants where owner_id = auth.uid()))
  with check (restaurant_id in (select id from public.restaurants where owner_id = auth.uid()));

drop policy if exists "owner delete own push" on public.push_subscriptions;
create policy "owner delete own push" on public.push_subscriptions
  for delete to authenticated
  using (restaurant_id in (select id from public.restaurants where owner_id = auth.uid()));

drop policy if exists "admin all push" on public.push_subscriptions;
create policy "admin all push" on public.push_subscriptions
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- ===== إرسال الإشعار لما طلب جديد ينزل ================================
-- بنستخدم pg_net عشان ننده الـedge function من جوه قاعدة البيانات.
create extension if not exists pg_net;

create or replace function public.notify_new_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text := 'https://fpbekhovhyivnwioximc.supabase.co/functions/v1/push-order';
  v_key text := 'sb_publishable_gIoGtSamiHU9qWJb__uWCQ_5BUY6XY1';
begin
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_key,
      'Authorization', 'Bearer ' || v_key
    ),
    body := jsonb_build_object('order_id', new.id),
    timeout_milliseconds := 5000
  );
  return new;
end $$;

drop trigger if exists trg_notify_new_order on public.orders;
create trigger trg_notify_new_order
  after insert on public.orders
  for each row execute function public.notify_new_order();

-- ===== صلاحيات الحسابات ================================================
-- RLS لوحده مش كفاية: لازم grant على الجدول نفسه، وإلا أي كتابة من صاحب
-- المطعم بترجع 42501 permission denied حتى لو الـpolicy سامحة.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- ===== صلاحيات الـedge function (service_role) ==========================
-- service_role بيتخطى RLS، بس محتاج grants على الجداول.
grant usage on schema public to service_role;
grant select on public.orders, public.order_items, public.restaurants to service_role;
grant select, insert, update, delete on public.push_subscriptions to service_role;
