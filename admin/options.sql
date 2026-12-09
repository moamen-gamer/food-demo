alter table public.dishes add column if not exists option_groups jsonb not null default '[]'::jsonb;

update public.dishes set option_groups = '[
 {"id":"size","name":"الحجم","type":"single","required":true,"choices":[{"id":"m","name":"وسط","price":0},{"id":"l","name":"كبير","price":15}]},
 {"id":"extras","name":"إضافات","type":"multi","required":false,"choices":[{"id":"hot","name":"شطة زيادة","price":0},{"id":"onion","name":"بصل مقرمش زيادة","price":5},{"id":"sauce","name":"صلصة زيادة","price":5}]}
]'::jsonb where id = 'koshari-tahrir-koshari-med';

update public.dishes set option_groups = '[
 {"id":"size","name":"الحجم","type":"single","required":true,"choices":[{"id":"s","name":"وسط","price":0},{"id":"l","name":"كبير","price":60}]},
 {"id":"extras","name":"إضافات","type":"multi","required":false,"choices":[{"id":"cheese","name":"جبنة زيادة","price":15},{"id":"olive","name":"زيتون","price":10},{"id":"spicy","name":"توابل حارة","price":5}]}
]'::jsonb where id in ('pizza-stanley-margherita','pizza-stanley-veggie','pizza-stanley-bbq','pizza-stanley-mix');

update public.dishes set option_groups = '[
 {"id":"extras","name":"إضافات","type":"multi","required":false,"choices":[{"id":"cheddar","name":"جبنة شيدر","price":15},{"id":"bacon","name":"بيكون","price":20},{"id":"hotsauce","name":"صوص حار","price":8}]}
]'::jsonb where id in ('burger-smouha-classic','burger-smouha-double','burger-smouha-chicken');

update public.dishes set option_groups = '[
 {"id":"extras","name":"إضافات","type":"multi","required":false,"choices":[{"id":"cheese","name":"جبنة","price":10},{"id":"fries_in","name":"بطاطس جوه الساندويتش","price":10},{"id":"garlic","name":"صوص ثوم زيادة","price":5}]}
]'::jsonb where id in ('shawarma-shatby-chicken','shawarma-shatby-meat');

update public.dishes set option_groups = '[
 {"id":"size","name":"الحجم","type":"single","required":true,"choices":[{"id":"p1","name":"نفر","price":0},{"id":"p15","name":"نفر ونص","price":60}]}
]'::jsonb where id in ('grill-anfoushi-mixed','grill-anfoushi-kebab','grill-anfoushi-kofta','grill-anfoushi-chicken');

select count(*) as with_options from public.dishes where jsonb_array_length(option_groups) > 0;

-- الأصناف في الطلب بتحمل اختيارات العميل (الحجم/الإضافات) والملاحظة
alter table public.order_items add column if not exists options text;
alter table public.order_items add column if not exists note text;
