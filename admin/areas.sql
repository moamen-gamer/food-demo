-- مناطق التوصيل لكل مطعم ------------------------------------------------
-- شغّل السطرين دول مرة واحدة من SQL Editor في Supabase.
alter table public.restaurants
  add column if not exists delivery_areas text[] not null default '{}';

-- رسوم اختيارية لكل منطقة: {"smouha": 15, "agamy": 40}
alter table public.restaurants
  add column if not exists area_fees jsonb not null default '{}'::jsonb;
