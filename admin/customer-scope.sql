-- ==========================================================================
-- Alex Food — صلاحيات حساب العميل
-- العميل يعدّل بياناته هو بس: الاسم والرقم والعنوان والمنطقة، ويشوف طلباته هو.
-- مفيش أي وصول مباشر لجداول العملاء، وكل حاجة بتعدي على دوال بالتوكن.
-- ==========================================================================

-- ---------------------------------------------------------------------------
-- 1) تعديل بيانات العميل (اسم ورقم) — بيحافظ على نفس الحساب وطلباته
-- ---------------------------------------------------------------------------
create or replace function public.customer_update_profile(p_token text, p_name text default null, p_phone text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cid uuid;
  v_c public.customers%rowtype;
  v_phone text;
  v_taken uuid;
begin
  select customer_id into v_cid from public.customer_sessions where token = p_token;
  if v_cid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into v_c from public.customers where id = v_cid;

  if p_name is not null then
    if length(btrim(p_name)) < 2 then
      raise exception 'NAME_INVALID' using errcode = '22023';
    end if;
    update public.customers set name = btrim(p_name) where id = v_cid;
  end if;

  if p_phone is not null and btrim(p_phone) <> '' then
    v_phone := public.norm_phone(p_phone);
    if v_phone ~ '^01[0-9]{9}$' then v_phone := '+20' || substr(v_phone, 2); end if;
    if length(v_phone) < 11 then
      raise exception 'PHONE_INVALID' using errcode = '22023';
    end if;
    if v_phone <> v_c.phone then
      select id into v_taken from public.customers where phone = v_phone and id <> v_cid;
      if v_taken is not null then
        raise exception 'PHONE_TAKEN' using errcode = '22023';
      end if;
      -- نفس صف العميل بيتحدّث، فطلباته وعناوينه ومفضلته بتفضل معاه
      update public.customers set phone = v_phone where id = v_cid;
    end if;
  end if;

  select * into v_c from public.customers where id = v_cid;
  return jsonb_build_object('ok', true, 'customer', jsonb_build_object(
    'id', v_c.id, 'phone', v_c.phone, 'name', v_c.name));
end $$;
grant execute on function public.customer_update_profile(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) طلب جديد: ممنوع حد يحط customer_id بتاع حد تاني
--    العميل لازم يبعت توكن جلسته في هيدر x-customer-token
-- ---------------------------------------------------------------------------
create or replace function public.request_customer_token()
returns text
language plpgsql
stable
as $$
declare v text;
begin
  begin
    v := (current_setting('request.headers', true)::json ->> 'x-customer-token');
  exception when others then
    v := null;
  end;
  return nullif(btrim(coalesce(v, '')), '');
end $$;

create or replace function public.guard_order_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_tok text;
begin
  if new.customer_id is null then
    return new;  -- طلب من غير حساب: مسموح
  end if;
  v_tok := public.request_customer_token();
  if v_tok is null or not exists (
    select 1 from public.customer_sessions s
     where s.token = v_tok and s.customer_id = new.customer_id
  ) then
    raise exception 'CUSTOMER_MISMATCH' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists orders_insert_guard on public.orders;
create trigger orders_insert_guard before insert on public.orders
  for each row execute function public.guard_order_insert();

-- نفس الحماية على أصناف الطلب: ممنوع تضيف أصناف لطلب حد تاني
create or replace function public.guard_order_item_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_cid uuid; v_tok text;
begin
  select customer_id into v_cid from public.orders where id = new.order_id;
  if v_cid is null then
    return new;  -- طلب من غير حساب
  end if;
  v_tok := public.request_customer_token();
  if v_tok is null or not exists (
    select 1 from public.customer_sessions s
     where s.token = v_tok and s.customer_id = v_cid
  ) then
    raise exception 'CUSTOMER_MISMATCH' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists order_items_insert_guard on public.order_items;
create trigger order_items_insert_guard before insert on public.order_items
  for each row execute function public.guard_order_item_insert();

-- ---------------------------------------------------------------------------
-- 3) قراءة وكتابة مباشرة على جداول العملاء: ممنوعة تمامًا
-- ---------------------------------------------------------------------------
revoke all on public.customers         from anon, authenticated;
revoke all on public.customer_sessions from anon, authenticated;
revoke all on public.addresses         from anon, authenticated;
revoke all on public.customer_favorites from anon, authenticated;
grant select on public.restaurants, public.dishes to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4) إنشاء الطلبات: مسموح للعميل (anon) زي الأول، والحماية بقت في الـ trigger
-- ---------------------------------------------------------------------------
grant insert on public.orders to anon;
grant insert on public.order_items to anon;
