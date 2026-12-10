begin;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bd8f7b2a-663a-46ce-becd-a81e1050d8a6","role":"authenticated"}', true);

with t as (
  select public.owner_scope() as rid
),
c as (
  select (select rid from t) as rid
),
checks as (
  select 'commission' as k, (select case when exists (select 1 from public.restaurants r where r.owner_id = 'bd8f7b2a-663a-46ce-becd-a81e1050d8a6' and r.commission_rate = 0) then 'CHANGED' else 'same' end) as v
)
select
  (select public.owner_stats() ->> 'count') as stats_count,
  (select public.owner_stats() ->> 'sales') as stats_sales,
  (select jsonb_array_length(public.owner_reviews())) as reviews,
  (select jsonb_array_length(public.owner_customers() -> 'list')) as customers,
  (select public.owner_scope()) as rid;

rollback;
