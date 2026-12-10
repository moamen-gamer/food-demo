-- ==========================================================================
-- Alex Food — سجل النشاط (كل حاجة بتحصل في المنصة، مين عملها وامتى)
-- شغّل الملف ده مرة واحدة في محرر SQL في Supabase (آمن لو اتعاد تشغيله).
--
-- الفكرة: الجدول بيتكتب من تريجرز على الجداول نفسها، فمفيش حاجة بتعتمد على
-- الواجهة. أي تعديل مباشر في الداتابيز بيتسجل برضه (بساعتها الفاعل = system).
-- ==========================================================================

create table if not exists public.activity_log (
  id            bigserial primary key,
  created_at    timestamptz not null default now(),
  kind          text not null,
  restaurant_id text,
  actor_id      uuid,
  actor_email   text,
  actor_role    text not null default 'system',
  entity        text not null default '',
  entity_id     text not null default '',
  summary       text not null default '',
  meta          jsonb not null default '{}'::jsonb
);

create index if not exists activity_log_time_idx on public.activity_log (created_at desc);
create index if not exists activity_log_resto_idx on public.activity_log (restaurant_id, created_at desc);
create index if not exists activity_log_kind_idx on public.activity_log (kind, created_at desc);

alter table public.activity_log enable row level security;
revoke all on public.activity_log from anon, authenticated;

-- مين اللي بيعمل الحركة؟ (الحساب اللي داخل، ودوره)
create or replace function public.af_actor_info()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', u.id,
    'email', u.email,
    'role', case
      when u.id = '10a0af9b-6fe5-4446-93ce-16f2322533ff'::uuid then 'platform_admin'
      when exists (select 1 from public.restaurants r where r.owner_id = u.id) then 'owner'
      else 'staff'
    end)
  from auth.users u
  where u.id = auth.uid();
$$;

-- دالة كتابة موحّدة
create or replace function public.af_log(
  p_kind text, p_restaurant text, p_entity text, p_entity_id text,
  p_summary text, p_meta jsonb default '{}'::jsonb, p_role text default null, p_email text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a jsonb := coalesce(public.af_actor_info(), '{}'::jsonb);
begin
  insert into public.activity_log(kind, restaurant_id, actor_id, actor_email, actor_role, entity, entity_id, summary, meta)
  values (p_kind, p_restaurant, nullif(a->>'id','')::uuid, coalesce(p_email, a->>'email'),
          coalesce(p_role, a->>'role', 'system'), coalesce(p_entity,''), coalesce(p_entity_id,''),
          coalesce(p_summary,''), coalesce(p_meta, '{}'::jsonb));
end $$;

-- ===================== الطلبات =====================
create or replace function public.af_log_order()
returns trigger language plpgsql security definer set search_path = public as $$
declare a jsonb := coalesce(public.af_actor_info(), '{}'::jsonb);
        k text; s text; role text; cust text;
begin
  if tg_op = 'INSERT' then
    select coalesce(nullif(name,''), phone) into cust from public.customers where id = new.customer_id;
    k := 'order_created';
    role := case when a->>'role' is null then (case when new.customer_id is not null then 'customer' else 'system' end) else a->>'role' end;
    s := 'طلب جديد #' || coalesce(new.code,'') || ' من ' || coalesce(cust, nullif(new.customer_name,''), 'عميل')
         || ' · ' || coalesce(new.total,0) || ' ج.م'
         || case when new.scheduled_for is not null
                 then ' · مجدول ' || to_char(new.scheduled_for at time zone 'Africa/Cairo', 'DD/MM HH24:MI')
                 else '' end
         || case when coalesce(new.discount,0) > 0
                 then ' · خصم نقاط ' || new.discount || ' ج.م'
                 else '' end;
    perform public.af_log(k, new.restaurant_id, 'order', new.id::text, s,
      jsonb_build_object('code', new.code, 'status', new.status, 'total', new.total,
                         'subtotal', new.subtotal, 'delivery_fee', new.delivery_fee,
                         'scheduled_for', new.scheduled_for,
                         'discount', new.discount, 'points_used', new.points_used,
                         'customer', coalesce(cust, new.customer_name), 'phone', new.customer_phone),
      role, null);
    return new;
  end if;

  if new.status is distinct from old.status then
    k := case new.status
           when 'accepted'   then 'order_accepted'
           when 'rejected'   then 'order_rejected'
           when 'canceled'   then 'order_canceled'
           when 'on_the_way' then 'order_on_the_way'
           when 'delivered'  then 'order_delivered'
           else 'order_status' end;
    s := 'الطلب #' || coalesce(new.code,'') || ' بقى ' ||
         case new.status
           when 'new' then 'جديد' when 'accepted' then 'مقبول' when 'rejected' then 'مرفوض'
           when 'on_the_way' then 'في الطريق' when 'delivered' then 'تم التسليم'
           when 'canceled' then 'ملغي' else new.status end ||
         ' (كان ' || case old.status
           when 'new' then 'جديد' when 'accepted' then 'مقبول' when 'rejected' then 'مرفوض'
           when 'on_the_way' then 'في الطريق' when 'delivered' then 'تم التسليم'
           when 'canceled' then 'ملغي' else coalesce(old.status,'') end || ')';
    perform public.af_log(k, new.restaurant_id, 'order', new.id::text, s,
      jsonb_build_object('code', new.code, 'status', new.status, 'old_status', old.status, 'total', new.total));
  end if;
  return new;
end $$;

drop trigger if exists orders_activity on public.orders;
create trigger orders_activity after insert or update on public.orders
  for each row execute function public.af_log_order();

-- ===================== الأصناف =====================
create or replace function public.af_log_dish()
returns trigger language plpgsql security definer set search_path = public as $$
declare d public.dishes;
begin
  if tg_op = 'DELETE' then
    perform public.af_log('dish_deleted', old.restaurant_id, 'dish', old.id,
      'مسح صنف: ' || coalesce(old.name,'') , jsonb_build_object('name', old.name, 'price', old.price));
    return old;
  end if;

  d := new;
  if tg_op = 'INSERT' then
    perform public.af_log('dish_added', d.restaurant_id, 'dish', d.id,
      'ضاف صنف: ' || coalesce(d.name,'') || ' بـ' || coalesce(d.price,0) || ' ج.م',
      jsonb_build_object('name', d.name, 'price', d.price, 'category', d.category));
    return new;
  end if;

  if d.price is distinct from old.price then
    perform public.af_log('dish_price', d.restaurant_id, 'dish', d.id,
      'غيّر سعر «' || coalesce(d.name,'') || '» من ' || coalesce(old.price,0) || ' لـ' || coalesce(d.price,0) || ' ج.م',
      jsonb_build_object('name', d.name, 'old_price', old.price, 'price', d.price));
  end if;
  if d.is_available is distinct from old.is_available then
    perform public.af_log(case when d.is_available then 'dish_available' else 'dish_paused' end,
      d.restaurant_id, 'dish', d.id,
      case when d.is_available then 'رجّع «' || coalesce(d.name,'') || '» متاح'
           else 'وقّف «' || coalesce(d.name,'') || '» مؤقتًا' end,
      jsonb_build_object('name', d.name, 'is_available', d.is_available));
  end if;
  if d.name is distinct from old.name or d.description is distinct from old.description
     or d.category is distinct from old.category or d.image is distinct from old.image
     or d.sort_order is distinct from old.sort_order then
    perform public.af_log('dish_updated', d.restaurant_id, 'dish', d.id,
      'عدّل بيانات صنف: ' || coalesce(d.name,''),
      jsonb_build_object('name', d.name, 'old_name', old.name, 'category', d.category));
  end if;
  return new;
end $$;

drop trigger if exists dishes_activity on public.dishes;
create trigger dishes_activity after insert or update or delete on public.dishes
  for each row execute function public.af_log_dish();

-- ===================== المطاعم =====================
create or replace function public.af_log_restaurant()
returns trigger language plpgsql security definer set search_path = public as $$
declare jn jsonb; jo jsonb;
begin
  if tg_op <> 'INSERT' then jo := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then jn := to_jsonb(new); end if;
  if tg_op = 'INSERT' then
    perform public.af_log('restaurant_added', new.id, 'restaurant', new.id,
      'أضاف مطعم: ' || coalesce(new.name,''), jsonb_build_object('name', new.name, 'area', new.area));
    return new;
  end if;
  if tg_op = 'DELETE' then
    perform public.af_log('restaurant_deleted', old.id, 'restaurant', old.id,
      'مسح مطعم: ' || coalesce(old.name,''), jsonb_build_object('name', old.name));
    return old;
  end if;

  if new.is_open is distinct from old.is_open then
    perform public.af_log(case when new.is_open then 'restaurant_opened' else 'restaurant_closed' end,
      new.id, 'restaurant', new.id,
      case when new.is_open then 'فتح المطعم: ' || coalesce(new.name,'')
           else 'قفل المطعم: ' || coalesce(new.name,'') end,
      jsonb_build_object('name', new.name, 'is_open', new.is_open));
  end if;

  if coalesce(jn->>'owner_id','') is distinct from coalesce(jo->>'owner_id','')
     or coalesce(jn->>'owner_email','') is distinct from coalesce(jo->>'owner_email','') then
    if coalesce(jn->>'owner_id','') <> '' then
      perform public.af_log('owner_linked', new.id, 'restaurant', new.id,
        'ربط حساب صاحب المطعم «' || coalesce(new.name,'') || '»' ||
        case when coalesce(jn->>'owner_email','') <> '' then ' · ' || (jn->>'owner_email') else '' end,
        jsonb_build_object('name', new.name, 'owner_email', jn->>'owner_email'));
    else
      perform public.af_log('owner_unlinked', new.id, 'restaurant', new.id,
        'فك ربط حساب «' || coalesce(new.name,'') || '»',
        jsonb_build_object('name', new.name, 'old_owner_email', jo->>'owner_email'));
    end if;
  end if;

  if new.commission_rate is distinct from old.commission_rate then
    perform public.af_log('commission_rate', new.id, 'restaurant', new.id,
      'غيّر عمولة «' || coalesce(new.name,'') || '» من ' || coalesce(old.commission_rate,0) || '% لـ' || coalesce(new.commission_rate,0) || '%',
      jsonb_build_object('name', new.name, 'old_rate', old.commission_rate, 'rate', new.commission_rate));
  end if;

  if (jn->>'open_time') is distinct from (jo->>'open_time')
     or (jn->>'close_time') is distinct from (jo->>'close_time')
     or (jn->>'closed_days') is distinct from (jo->>'closed_days') then
    perform public.af_log('restaurant_hours', new.id, 'restaurant', new.id,
      'غيّر مواعيد «' || coalesce(new.name,'') || '»',
      jsonb_build_object('name', new.name, 'open_time', jn->>'open_time', 'close_time', jn->>'close_time'));
  end if;

  if (jn->>'name') is distinct from (jo->>'name') or (jn->>'area') is distinct from (jo->>'area')
     or (jn->>'delivery_fee') is distinct from (jo->>'delivery_fee') or (jn->>'min_order') is distinct from (jo->>'min_order')
     or (jn->>'cover') is distinct from (jo->>'cover') or (jn->>'cuisine') is distinct from (jo->>'cuisine')
     or (jn->>'phone_number') is distinct from (jo->>'phone_number') or (jn->>'whatsapp_number') is distinct from (jo->>'whatsapp_number')
     or (jn->>'delivery_time') is distinct from (jo->>'delivery_time') or (jn->>'tag') is distinct from (jo->>'tag')
     or (jn->>'rating') is distinct from (jo->>'rating') or (jn->>'sort_order') is distinct from (jo->>'sort_order')
     or (jn->>'free_delivery_over') is distinct from (jo->>'free_delivery_over')
     or (jn->>'delivery_areas') is distinct from (jo->>'delivery_areas')
     or (jn->>'area_fees') is distinct from (jo->>'area_fees') then
    perform public.af_log('restaurant_updated', new.id, 'restaurant', new.id,
      'عدّل بيانات مطعم: ' || coalesce(new.name,''),
      jsonb_build_object('name', new.name, 'old_name', old.name, 'area', new.area, 'fee', new.delivery_fee));
  end if;
  return new;
end $$;

drop trigger if exists restaurants_activity on public.restaurants;
create trigger restaurants_activity after insert or update or delete on public.restaurants
  for each row execute function public.af_log_restaurant();

-- ===================== التقييمات =====================
create or replace function public.af_log_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.af_log('review_added', new.restaurant_id, 'review', new.id::text,
      'تقييم جديد ' || coalesce(new.rating,0) || '/٥' ||
      case when coalesce(new.comment,'') <> '' then ': ' || left(new.comment, 60) else '' end,
      jsonb_build_object('rating', new.rating), 'customer', null);
    return new;
  end if;
  if new.status is distinct from old.status then
    perform public.af_log(case when new.status = 'hidden' then 'review_hidden' else 'review_published' end,
      new.restaurant_id, 'review', new.id::text,
      case when new.status = 'hidden' then 'خبّى تقييم' else 'رجّع تقييم للنشر' end,
      jsonb_build_object('rating', new.rating, 'status', new.status));
  end if;
  return new;
end $$;

drop trigger if exists reviews_activity on public.reviews;
create trigger reviews_activity after insert or update on public.reviews
  for each row execute function public.af_log_review();

-- ===================== العملاء الجدد =====================
create or replace function public.af_log_customer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.af_log('customer_signup', null, 'customer', new.id::text,
    'عميل جديد سجل: ' || coalesce(nullif(new.name,''), new.phone),
    jsonb_build_object('name', new.name, 'phone', new.phone), 'customer', null);
  return new;
end $$;

drop trigger if exists customers_activity on public.customers;
create trigger customers_activity after insert on public.customers
  for each row execute function public.af_log_customer();

-- ===================== مناطق التوصيل =====================
create or replace function public.af_log_area()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.af_log(case when new.active then 'area_open' else 'area_close' end, null, 'area', new.area_id,
    case when new.active then 'فتح منطقة: ' || new.area_id else 'قفل منطقة: ' || new.area_id end,
    jsonb_build_object('area', new.area_id, 'active', new.active));
  return new;
end $$;

drop trigger if exists area_status_activity on public.area_status;
create trigger area_status_activity after insert or update on public.area_status
  for each row execute function public.af_log_area();

-- ===================== إعدادات المنصة =====================
create or replace function public.af_log_settings()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.af_log('settings_updated', null, 'settings', '1', 'حدّث إعدادات المنصة',
    jsonb_build_object('brand_name', new.brand_name, 'default_commission_rate', new.default_commission_rate));
  return new;
end $$;

drop trigger if exists settings_activity on public.platform_settings;
create trigger settings_activity after update on public.platform_settings
  for each row execute function public.af_log_settings();

-- ===================== تسجيل الدخول =====================
create or replace function public.panel_log_session(p_app text default 'admin')
returns jsonb language plpgsql security definer set search_path = public as $$
declare a jsonb := coalesce(public.af_actor_info(), '{}'::jsonb);
begin
  if a->>'id' is null then return jsonb_build_object('ok', false); end if;
  perform public.af_log('signin', null, 'session', coalesce(a->>'id',''),
    'دخول على ' || case p_app when 'restaurant' then 'تطبيق المطاعم' else 'تطبيق الإدارة' end ||
    case when coalesce(a->>'email','') <> '' then ' · ' || (a->>'email') else '' end,
    jsonb_build_object('app', p_app));
  return jsonb_build_object('ok', true);
end $$;

-- ===================== قراءة السجل (لصاحب المنصة بس) =====================
create or replace function public.panel_activity(
  p_restaurant text default null, p_kind text default null,
  p_from date default null, p_to date default null, p_limit int default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) into v from (
    select a.id, a.created_at, a.kind, a.restaurant_id, r.name as restaurant_name,
           a.actor_role, a.actor_email, a.entity, a.entity_id, a.summary, a.meta
      from public.activity_log a
      left join public.restaurants r on r.id = a.restaurant_id
     where (p_restaurant is null or p_restaurant = '' or a.restaurant_id = p_restaurant)
       and (p_kind is null or p_kind = '' or a.kind = p_kind)
       and (p_from is null or (a.created_at at time zone 'Africa/Cairo')::date >= p_from)
       and (p_to   is null or (a.created_at at time zone 'Africa/Cairo')::date <= p_to)
     order by a.created_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 500))
  ) x;
  return v;
end $$;

-- ===================== كل حاجة عن مطعم واحد =====================
create or replace function public.panel_restaurant_detail(p_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  select jsonb_build_object(
    'resto', to_jsonb(r),
    'owner', jsonb_build_object(
      'linked', r.owner_id is not null,
      'email', coalesce(r.owner_email, (select u.email from auth.users u where u.id = r.owner_id)),
      'owner_since', (select u.created_at from auth.users u where u.id = r.owner_id)),
    'dishes', jsonb_build_object(
      'total', (select count(*) from public.dishes d where d.restaurant_id = r.id),
      'available', (select count(*) from public.dishes d where d.restaurant_id = r.id and d.is_available),
      'paused', (select count(*) from public.dishes d where d.restaurant_id = r.id and not d.is_available)),
    'orders', jsonb_build_object(
      'all', (select count(*) from public.orders o where o.restaurant_id = r.id),
      'today', (select count(*) from public.orders o where o.restaurant_id = r.id
                 and (o.created_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date),
      'month', (select count(*) from public.orders o where o.restaurant_id = r.id
                 and (o.created_at at time zone 'Africa/Cairo')::date >= date_trunc('month', (now() at time zone 'Africa/Cairo'))::date),
      'new', (select count(*) from public.orders o where o.restaurant_id = r.id and o.status = 'new'),
      'delivered', (select count(*) from public.orders o where o.restaurant_id = r.id and o.status = 'delivered'),
      'rejected', (select count(*) from public.orders o where o.restaurant_id = r.id and o.status = 'rejected'),
      'canceled', (select count(*) from public.orders o where o.restaurant_id = r.id and o.status = 'canceled'),
      'sales_all', (select coalesce(sum(o.subtotal),0) from public.orders o where o.restaurant_id = r.id
                     and o.status in ('accepted','on_the_way','delivered')),
      'sales_month', (select coalesce(sum(o.subtotal),0) from public.orders o where o.restaurant_id = r.id
                     and o.status in ('accepted','on_the_way','delivered')
                     and (o.created_at at time zone 'Africa/Cairo')::date >= date_trunc('month', (now() at time zone 'Africa/Cairo'))::date)),
    'commission', jsonb_build_object(
      'rate', coalesce(r.commission_rate, 10),
      'all', (select coalesce(round(sum(o.subtotal * coalesce(r.commission_rate,10) / 100.0)),0) from public.orders o
               where o.restaurant_id = r.id and o.status in ('accepted','on_the_way','delivered')),
      'month', (select coalesce(round(sum(o.subtotal * coalesce(r.commission_rate,10) / 100.0)),0) from public.orders o
               where o.restaurant_id = r.id and o.status in ('accepted','on_the_way','delivered')
                 and (o.created_at at time zone 'Africa/Cairo')::date >= date_trunc('month', (now() at time zone 'Africa/Cairo'))::date)),
    'reviews', jsonb_build_object(
      'count', (select count(*) from public.reviews v where v.restaurant_id = r.id),
      'published', (select count(*) from public.reviews v where v.restaurant_id = r.id and v.status = 'published'),
      'hidden', (select count(*) from public.reviews v where v.restaurant_id = r.id and v.status = 'hidden'),
      'avg', (select coalesce(round(avg(v.rating)::numeric, 2), 0) from public.reviews v where v.restaurant_id = r.id and v.status = 'published')),
    'recent_orders', coalesce((
      select jsonb_agg(o order by o.created_at desc) from (
        select o.code, o.status, o.total, o.customer_name, o.created_at
          from public.orders o where o.restaurant_id = r.id
         order by o.created_at desc limit 6) o), '[]'::jsonb),
    'recent_activity', coalesce((
      select jsonb_agg(a order by a.created_at desc) from (
        select a.kind, a.summary, a.actor_role, a.actor_email, a.created_at
          from public.activity_log a where a.restaurant_id = r.id
         order by a.created_at desc limit 8) a), '[]'::jsonb)
  ) into v
  from public.restaurants r
  where r.id = p_id;

  if v is null then raise exception 'NOT_FOUND'; end if;
  return v;
end $$;

grant execute on function public.panel_activity(text, text, date, date, int) to authenticated;
grant execute on function public.panel_restaurant_detail(text) to authenticated;
grant execute on function public.panel_log_session(text) to authenticated;

revoke all on function public.af_log(text, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
