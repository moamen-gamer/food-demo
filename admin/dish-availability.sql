-- ===== منع طلب صنف المطعم وقفه =================================================
-- المطعم لما يدوس «وقفه مؤقتًا» الصنف بيتشال من قايمة العميل (data-loader)،
-- لكن لو الصنف كان في سلة العميل من قبل كده، الطلب كان بيفضل يمشي.
-- الهنا بنرفضه في الداتابيز نفسها، مش في الصفحة.

create or replace function public.order_items_check_dish_available()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.dish_id is null or length(trim(new.dish_id)) = 0 then
    return new;  -- صنف من غير معرّف (طلبات قديمة): مسموح زي ما هو
  end if;
  if exists (select 1 from public.dishes d where d.id = new.dish_id and d.is_available is false) then
    raise exception 'DISH_UNAVAILABLE' using errcode = '23514';
  end if;
  if not exists (select 1 from public.dishes d where d.id = new.dish_id) then
    raise exception 'DISH_NOT_FOUND' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists order_items_check_dish_available on public.order_items;
create trigger order_items_check_dish_available
  before insert on public.order_items
  for each row execute function public.order_items_check_dish_available();
