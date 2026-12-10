-- ===== رفع صور الأصناف من موبايل صاحب المطعم =================================
-- البكت موجود والقراءة عامة، لكن الرفع كان مقفول على حساب المنصة بس،
-- فصاحب المطعم كان بياخد «new row violates row-level security policy» بالإنجليزي.

drop policy if exists "owner upload food images" on storage.objects;
create policy "owner upload food images" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'food-images');

drop policy if exists "owner update food images" on storage.objects;
create policy "owner update food images" on storage.objects
  for update to authenticated
  using (bucket_id = 'food-images')
  with check (bucket_id = 'food-images');
