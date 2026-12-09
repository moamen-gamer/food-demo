-- ===== المرحلة 1: حساب العميل برقم الموبايل (بدون كود تحقق) =====
-- الحساب مربوط بالرقم، والجلسة ليها توكن، فإضافة كود تحقق بعدين = خطوة واحدة قبل إصدار التوكن.

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,
  name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.customer_sessions (
  token text primary key,
  customer_id uuid not null references public.customers(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  phone_verified boolean not null default false
);

create table if not exists public.addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  label text not null default 'home',
  area_id text,
  area_name text,
  details text not null default '',
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists addresses_customer_idx on public.addresses(customer_id);
alter table public.orders add column if not exists customer_id uuid;

alter table public.customers enable row level security;
alter table public.customer_sessions enable row level security;
alter table public.addresses enable row level security;
grant usage on schema public to anon, authenticated;

create or replace function public.norm_phone(p text) returns text language sql immutable as $$
  select regexp_replace(coalesce(p,''), '[^0-9+]', '', 'g');
$$;

create or replace function public.customer_start(p_phone text, p_name text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_phone text; v_c customers; v_token text;
begin
  v_phone := norm_phone(p_phone);
  if v_phone ~ '^01[0-9]{9}$' then v_phone := '+20' || substr(v_phone, 2); end if;
  if length(v_phone) < 11 then raise exception 'PHONE_INVALID'; end if;
  insert into customers(phone, name) values (v_phone, coalesce(nullif(trim(p_name),''),''))
    on conflict (phone) do update set name = case when excluded.name <> '' then excluded.name else customers.name end
    returning * into v_c;
  v_token := encode(gen_random_bytes(18), 'hex');
  insert into customer_sessions(token, customer_id) values (v_token, v_c.id);
  return jsonb_build_object('token', v_token, 'customer', jsonb_build_object('id', v_c.id, 'phone', v_c.phone, 'name', v_c.name));
end $$;

create or replace function public.customer_fetch(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c customers; v_addrs jsonb; v_orders jsonb;
begin
  select c.* into v_c from customer_sessions s join customers c on c.id = s.customer_id where s.token = p_token;
  if v_c.id is null then raise exception 'SESSION_INVALID'; end if;
  update customer_sessions set last_seen = now() where token = p_token;
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'label',a.label,'area_id',a.area_id,'area_name',a.area_name,'details',a.details,'is_default',a.is_default)
           order by a.is_default desc, a.created_at), '[]'::jsonb) into v_addrs
    from addresses a where a.customer_id = v_c.id;
  select coalesce(jsonb_agg(o order by o.created_at desc), '[]'::jsonb) into v_orders from (
    select ord.id, ord.code, ord.restaurant_id, r.name as restaurant_name, ord.address,
           ord.subtotal, ord.delivery_fee, ord.total, ord.status, ord.created_at,
           (select jsonb_agg(jsonb_build_object('dish_id', oi.dish_id, 'name', oi.name, 'qty', oi.qty, 'price', oi.price) order by oi.name)
              from order_items oi where oi.order_id = ord.id) as items
      from orders ord left join restaurants r on r.id = ord.restaurant_id
     where ord.customer_id = v_c.id
     order by ord.created_at desc limit 30) o;
  return jsonb_build_object('customer', jsonb_build_object('id',v_c.id,'phone',v_c.phone,'name',v_c.name),
                            'addresses', v_addrs, 'orders', v_orders);
end $$;

create or replace function public.customer_save_address(p_token text, p_label text, p_area_id text, p_area_name text, p_details text, p_is_default boolean default false, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cid uuid; v_id uuid;
begin
  select customer_id into v_cid from customer_sessions where token = p_token;
  if v_cid is null then raise exception 'SESSION_INVALID'; end if;
  if coalesce(p_label,'') not in ('home','work','other') then p_label := 'home'; end if;
  if p_id is null then
    insert into addresses(customer_id, label, area_id, area_name, details, is_default)
    values (v_cid, p_label, p_area_id, p_area_name, coalesce(p_details,''), coalesce(p_is_default,false))
    returning id into v_id;
  else
    update addresses set label = p_label, area_id = p_area_id, area_name = p_area_name,
           details = coalesce(p_details,''), is_default = coalesce(p_is_default,false)
     where id = p_id and customer_id = v_cid returning id into v_id;
  end if;
  if coalesce(p_is_default,false) then
    update addresses set is_default = (id = v_id) where customer_id = v_cid;
  elsif not exists (select 1 from addresses where customer_id = v_cid and is_default) then
    update addresses set is_default = true where id = v_id;
  end if;
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.customer_delete_address(p_token text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cid uuid;
begin
  select customer_id into v_cid from customer_sessions where token = p_token;
  if v_cid is null then raise exception 'SESSION_INVALID'; end if;
  delete from addresses where id = p_id and customer_id = v_cid;
  if not exists (select 1 from addresses where customer_id = v_cid and is_default) then
    update addresses set is_default = true where id = (select id from addresses where customer_id = v_cid order by created_at limit 1);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.customer_set_default(p_token text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cid uuid;
begin
  select customer_id into v_cid from customer_sessions where token = p_token;
  if v_cid is null then raise exception 'SESSION_INVALID'; end if;
  update addresses set is_default = (id = p_id) where customer_id = v_cid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.customer_logout(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  delete from customer_sessions where token = p_token;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.customer_start(text,text) to anon, authenticated;
grant execute on function public.customer_fetch(text) to anon, authenticated;
grant execute on function public.customer_save_address(text,text,text,text,text,boolean,uuid) to anon, authenticated;
grant execute on function public.customer_delete_address(text,uuid) to anon, authenticated;
grant execute on function public.customer_set_default(text,uuid) to anon, authenticated;
grant execute on function public.customer_logout(text) to anon, authenticated;
