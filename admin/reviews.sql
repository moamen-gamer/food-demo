-- ===== المرحلة 3: تقييمات العملاء الحقيقية =====
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique,
  restaurant_id text,
  customer_id uuid references public.customers(id) on delete set null,
  rating int not null check (rating between 1 and 5),
  comment text,
  status text not null default 'published',
  created_at timestamptz not null default now()
);
create index if not exists reviews_restaurant_idx on public.reviews(restaurant_id);
alter table public.reviews enable row level security;
grant usage on schema public to anon, authenticated;

-- العميل يقيّم طلب اتسلّم مرة واحدة
create or replace function public.customer_review_submit(p_token text, p_order_id uuid, p_rating int, p_comment text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cid uuid; v_ord orders;
begin
  select customer_id into v_cid from customer_sessions where token = p_token;
  if v_cid is null then raise exception 'SESSION_INVALID'; end if;
  select * into v_ord from orders where id = p_order_id and customer_id = v_cid;
  if v_ord.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_ord.status <> 'delivered' then raise exception 'ORDER_NOT_DELIVERED'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'RATING_INVALID'; end if;
  insert into reviews(order_id, restaurant_id, customer_id, rating, comment)
  values (p_order_id, v_ord.restaurant_id, v_cid, p_rating, nullif(trim(coalesce(p_comment,'')), ''))
  on conflict (order_id) do update
     set rating = excluded.rating, comment = excluded.comment, created_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- متوسط التقييم وعدد المراجعات لكل مطعم (للموقع العام)
create or replace function public.restaurant_ratings()
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(restaurant_id, jsonb_build_object('rating', r, 'count', c)), '{}'::jsonb)
  from (
    select restaurant_id, round(avg(rating)::numeric, 2) as r, count(*) as c
      from reviews where status = 'published' and restaurant_id is not null
     group by restaurant_id
  ) t;
$$;

-- اللوحة: تشوف التقييمات وتوافق أو تخفي
create or replace function public.panel_reviews()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', v.id, 'order_code', o.code, 'restaurant_id', v.restaurant_id,
             'restaurant_name', r.name, 'rating', v.rating, 'comment', v.comment,
             'status', v.status, 'created_at', v.created_at,
             'customer_name', o.customer_name)
           order by v.created_at desc)
      from reviews v
      left join orders o on o.id = v.order_id
      left join restaurants r on r.id = v.restaurant_id), '[]'::jsonb);
end $$;

create or replace function public.panel_review_status(p_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_status not in ('published','hidden') then raise exception 'STATUS_INVALID'; end if;
  update reviews set status = p_status where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.customer_review_submit(text,uuid,int,text) to anon, authenticated;
grant execute on function public.restaurant_ratings() to anon, authenticated;
grant execute on function public.panel_reviews() to authenticated;
grant execute on function public.panel_review_status(uuid,text) to authenticated;
