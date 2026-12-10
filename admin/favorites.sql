-- ==========================================================================
-- Alex Food — المفضلة (المطاعم اللي العميل حفظها)
-- بتتحفظ على حساب العميل (رقم الموبايل) وبتتقرأ/تتكتب بس من خلال دوال بالتوكن.
-- ==========================================================================

create table if not exists public.customer_favorites (
  customer_id uuid not null references public.customers(id) on delete cascade,
  restaurant_id text not null,
  created_at timestamptz not null default now(),
  primary key (customer_id, restaurant_id)
);
create index if not exists customer_favorites_customer_idx on public.customer_favorites(customer_id);

alter table public.customer_favorites enable row level security;

create or replace function public.customer_id_by_token(p_token text)
returns uuid
language sql
security definer
set search_path = public
as $$
  select customer_id from public.customer_sessions where token = p_token;
$$;

create or replace function public.customer_favorites_get(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cid uuid;
  v_ids text[];
begin
  v_cid := public.customer_id_by_token(p_token);
  if v_cid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  select coalesce(array_agg(restaurant_id order by created_at), '{}')
    into v_ids
    from public.customer_favorites
   where customer_id = v_cid;
  return jsonb_build_object('favorites', to_jsonb(v_ids));
end $$;

create or replace function public.customer_favorite_set(p_token text, p_restaurant_id text, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cid uuid;
  v_ids text[];
begin
  v_cid := public.customer_id_by_token(p_token);
  if v_cid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_restaurant_id is null or length(btrim(p_restaurant_id)) = 0 then
    raise exception 'RESTAURANT_INVALID' using errcode = '22023';
  end if;

  if coalesce(p_on, false) then
    insert into public.customer_favorites(customer_id, restaurant_id)
    values (v_cid, btrim(p_restaurant_id))
    on conflict (customer_id, restaurant_id) do nothing;
  else
    delete from public.customer_favorites
     where customer_id = v_cid and restaurant_id = btrim(p_restaurant_id);
  end if;

  select coalesce(array_agg(restaurant_id order by created_at), '{}')
    into v_ids
    from public.customer_favorites
   where customer_id = v_cid;
  return jsonb_build_object('favorites', to_jsonb(v_ids));
end $$;

-- أول ما العميل يدخل بحسابه: نضيف اللي حفظه على الجهاز لقائمة حسابه، ونرجع القائمة النهائية
create or replace function public.customer_favorites_merge(p_token text, p_ids text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cid uuid;
  v_ids text[];
begin
  v_cid := public.customer_id_by_token(p_token);
  if v_cid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  insert into public.customer_favorites(customer_id, restaurant_id)
  select v_cid, btrim(x)
    from unnest(coalesce(p_ids, '{}')) as x
   where x is not null and length(btrim(x)) > 0
  on conflict (customer_id, restaurant_id) do nothing;

  select coalesce(array_agg(restaurant_id order by created_at), '{}')
    into v_ids
    from public.customer_favorites
   where customer_id = v_cid;
  return jsonb_build_object('favorites', to_jsonb(v_ids));
end $$;
