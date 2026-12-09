-- ==========================================================================
-- Alex Food — مخطط قاعدة البيانات على Supabase (Postgres)
-- شغّل الملف ده كله مرة واحدة من SQL Editor في مشروع Supabase.
-- ==========================================================================

-- 1) جدول المطاعم -----------------------------------------------------------
create table if not exists public.restaurants (
  id                 text primary key,
  name               text not null,
  cuisine            text not null default 'other',   -- مفتاح النوع: egyptian / pizza / grill ...
  cuisine_label      text not null default '',        -- اللي يظهر للمستخدم: "مصري · كشري"
  area               text not null default '',
  cover              text not null default '',        -- رابط صورة الغلاف
  rating             numeric(2,1) not null default 4.5 check (rating >= 0 and rating <= 5),
  delivery_time      text not null default '',        -- "٢٥–٣٥ دقيقة"
  delivery_fee       integer not null default 0 check (delivery_fee >= 0),
  min_order          integer not null default 0 check (min_order >= 0),
  free_delivery_over integer not null default 0 check (free_delivery_over >= 0),
  whatsapp_number    text not null default '',        -- بالصيغة الدولية بدون +
  phone_number       text not null default '',
  tag                text not null default '',        -- لافتة صغيرة: "الأكثر طلبًا"
  is_open            boolean not null default true,
  sort_order         integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 2) جدول الأصناف -----------------------------------------------------------
create table if not exists public.dishes (
  id            text primary key,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  name          text not null,
  description   text not null default '',
  price         integer not null check (price >= 0),
  category      text not null default 'منيو',          -- "cat" في الموقع
  image         text not null default '',
  is_available  boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists dishes_restaurant_idx on public.dishes (restaurant_id);
create index if not exists restaurants_sort_idx on public.restaurants (sort_order, name);

-- 3) تحديث updated_at تلقائيًا ---------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists restaurants_touch on public.restaurants;
create trigger restaurants_touch before update on public.restaurants
  for each row execute function public.touch_updated_at();

drop trigger if exists dishes_touch on public.dishes;
create trigger dishes_touch before update on public.dishes
  for each row execute function public.touch_updated_at();

-- 4) تأمين الجداول: القراءة للعامة، الكتابة للمسجلين بس ----------------------
alter table public.restaurants enable row level security;
alter table public.dishes      enable row level security;

-- أي حد (حتى مش مسجل) يقدر يقرا المنيو — الموقع العام محتاج كده
drop policy if exists "public read restaurants" on public.restaurants;
create policy "public read restaurants" on public.restaurants
  for select using (true);

drop policy if exists "public read dishes" on public.dishes;
create policy "public read dishes" on public.dishes
  for select using (true);

-- الكتابة والتعديل والحذف لحساب اللوحة بس (مش أي حد مسجل).
-- 1) اعمل المستخدم من Authentication → Users → Add user وفعّل "Auto confirm user"
-- 2) هات الـ user id من نفس الصفحة وحطه مكان ADMIN_USER_ID تحت
-- 3) شغّل السطرين دول، وبعدين الـ grants اللي تحتهم
drop policy if exists "admin write restaurants" on public.restaurants;
create policy "admin write restaurants" on public.restaurants
  for all to authenticated
  using (auth.uid() = 'ADMIN_USER_ID')
  with check (auth.uid() = 'ADMIN_USER_ID');

drop policy if exists "admin write dishes" on public.dishes;
create policy "admin write dishes" on public.dishes
  for all to authenticated
  using (auth.uid() = 'ADMIN_USER_ID')
  with check (auth.uid() = 'ADMIN_USER_ID');

-- 5) الصلاحيات على الجداول ---------------------------------------------------
-- مهم: الجداول اللي بتتعمل من SQL Editor مش بتاخد صلاحيات API أوتوماتيك.
-- من غير السطور دي الموقع هيجيب "permission denied for table restaurants".
grant usage on schema public to anon, authenticated;
grant select on public.restaurants, public.dishes to anon;
grant select, insert, update, delete on public.restaurants, public.dishes to authenticated;

-- 6) تخزين الصور -----------------------------------------------------------
-- السطر ده بيعمل bucket اسمه food-images ويخليه Public،
-- والسياسات اللي بعده بتخلي القراءة للكل والرفع لحساب اللوحة بس:
-- insert into storage.buckets (id, name, public) values ('food-images','food-images', true)
--   on conflict (id) do nothing;

drop policy if exists "public read food images" on storage.objects;
create policy "public read food images" on storage.objects
  for select using (bucket_id = 'food-images');

drop policy if exists "admin upload food images" on storage.objects;
create policy "admin upload food images" on storage.objects
  for insert to authenticated with check (bucket_id = 'food-images');

drop policy if exists "admin update food images" on storage.objects;
create policy "admin update food images" on storage.objects
  for update to authenticated using (bucket_id = 'food-images');

-- 7) بيانات البداية ----------------------------------------------
-- لو عايز المطاعم الستة التجريبية تبدأ بيها، استوردها من الموقع:
-- افتح اللوحة في وضع mock، وبعد كده انسخ البيانات… أو استخدم ملف seed.sql
-- المرفق لو موجود. غير كده، ضيف أول مطعم من اللوحة نفسها.
