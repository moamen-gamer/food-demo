-- ==========================================================================
-- Alex Food — المرحلة 3: الطلبات
-- شغّل الملف ده مرة واحدة بعد schema.sql (آمن لو اتعاد تشغيله).
-- ==========================================================================

-- 0) ربط كل مطعم بحساب المستخدم اللي بيديره -------------------------------
alter table public.restaurants add column if not exists owner_id uuid references auth.users(id) on delete set null;
create index if not exists restaurants_owner_idx on public.restaurants (owner_id);

-- 1) جدول الطلبات -----------------------------------------------------------
create table if not exists public.orders (
  id             uuid primary key default gen_random_uuid(),
  code           text not null default '',
  restaurant_id  text not null references public.restaurants(id) on delete cascade,
  customer_name  text not null default '',
  customer_phone text not null default '',
  address        text not null default '',
  notes          text not null default '',
  subtotal       integer not null default 0 check (subtotal >= 0),
  delivery_fee   integer not null default 0 check (delivery_fee >= 0),
  total          integer not null default 0 check (total >= 0),
  status         text not null default 'new',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  accepted_at    timestamptz,
  rejected_at    timestamptz,
  delivered_at   timestamptz
);

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('new', 'accepted', 'rejected', 'delivered', 'canceled'));

create index if not exists orders_restaurant_idx on public.orders (restaurant_id, created_at desc);
create index if not exists orders_status_idx on public.orders (status, created_at desc);

-- 2) أصناف الطلب ------------------------------------------------------------
create table if not exists public.order_items (
  id       bigserial primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  dish_id  text,
  name     text not null default '',
  price    integer not null default 0 check (price >= 0),
  qty      integer not null default 1 check (qty > 0)
);

create index if not exists order_items_order_idx on public.order_items (order_id);

-- 3) updated_at تلقائي ------------------------------------------------------
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

-- 4) الحماية ---------------------------------------------------------------
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;

-- أي حد يقدر يعمل طلب (ده اللي الموقع العام بيعمله)، بس ما يقدرش يقرا طلبات حد
drop policy if exists "public create orders" on public.orders;
create policy "public create orders" on public.orders
  for insert to anon, authenticated with check (true);

drop policy if exists "public create order items" on public.order_items;
create policy "public create order items" on public.order_items
  for insert to anon, authenticated with check (true);

-- صاحب المطعم بس (أو حساب اللوحة) يقدر يقرا ويغيّر حالة طلباته
drop policy if exists "staff read orders" on public.orders;
create policy "staff read orders" on public.orders
  for select to authenticated
  using (
    auth.uid() = '10a0af9b-6fe5-4446-93ce-16f2322533ff'
    or restaurant_id in (select id from public.restaurants where owner_id = auth.uid())
  );

drop policy if exists "staff update orders" on public.orders;
create policy "staff update orders" on public.orders
  for update to authenticated
  using (
    auth.uid() = '10a0af9b-6fe5-4446-93ce-16f2322533ff'
    or restaurant_id in (select id from public.restaurants where owner_id = auth.uid())
  )
  with check (
    auth.uid() = '10a0af9b-6fe5-4446-93ce-16f2322533ff'
    or restaurant_id in (select id from public.restaurants where owner_id = auth.uid())
  );

drop policy if exists "staff read order items" on public.order_items;
create policy "staff read order items" on public.order_items
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and (
          auth.uid() = '10a0af9b-6fe5-4446-93ce-16f2322533ff'
          or o.restaurant_id in (select id from public.restaurants where owner_id = auth.uid())
        )
    )
  );

-- 5) صلاحيات الجداول --------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert on public.orders to anon;
grant select, insert on public.order_items to anon;
grant select, insert, update, delete on public.orders to authenticated;
grant select, insert, update, delete on public.order_items to authenticated;
grant usage, select on sequence public.order_items_id_seq to anon, authenticated;

-- 6) Realtime (اختياري — اللوحة بتعمل polling كل ١٥ ثانية كمان) --------------
do $$
begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then null;
end $$;
