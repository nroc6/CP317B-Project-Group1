-- Basket: how products are sold (each / by weight / by weight in pieces), weekly stock, and photos.
-- Run once in the Supabase SQL editor (Dashboard → SQL Editor → New query → paste → Run).
-- Everything here only ADDS things, so code from before this change keeps working.

-- 1. Products: selling mode, stock, photo
alter table public.products
  add column if not exists sold_by       text    not null default 'each',
  add column if not exists weight_step   numeric(6,3),
  add column if not exists approx_weight numeric(8,3),
  add column if not exists weekly_stock  numeric(10,3),
  add column if not exists stock_left    numeric(10,3),
  add column if not exists image_url     text;

alter table public.products drop constraint if exists products_sold_by_check;
alter table public.products
  add constraint products_sold_by_check check (sold_by in ('each', 'weight', 'weight_pieces'));

alter table public.products drop constraint if exists products_stock_left_check;
alter table public.products
  add constraint products_stock_left_check check (stock_left is null or stock_left >= 0);

alter table public.products drop constraint if exists products_weekly_stock_check;
alter table public.products
  add constraint products_weekly_stock_check check (weekly_stock is null or weekly_stock >= 0);

-- Weighed items need a sensible step; pieces need a piece weight (otherwise the estimate would be $0).
alter table public.products drop constraint if exists products_selling_fields_check;
alter table public.products
  add constraint products_selling_fields_check check (
    (sold_by <> 'weight' or weight_step is null or weight_step > 0)
    and (sold_by <> 'weight_pieces' or approx_weight > 0)
  );

-- If an older rule limits category to the old list, remove it: the app checks categories itself
-- (new list: Produce, Bakery, Dairy & Eggs, Meat & Fish, Honey & Preserves, Prepared Food, Plants & Flowers, Other).
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.products'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%category%'
  loop
    execute format('alter table public.products drop constraint %I', c.conname);
  end loop;
end $$;

-- Existing lb/kg products were ordered in whole units: keep that behaviour.
update public.products
   set sold_by = 'weight', weight_step = 1
 where sold_by = 'each' and lower(unit) in ('lb', 'kg');

-- Old category names → new ones.
update public.products set category = 'Dairy & Eggs' where category = 'Dairy & Cheese';
update public.products set category = 'Meat & Fish'  where category = 'Meats & Dairy';

-- 2. Order items: weights need decimals (1.5 lb), plus how the item was sold and its line total.
-- If this line fails with "cannot alter type of a column used by a view or rule", a view or
-- security policy uses order_items.quantity: drop it, run this, then re-create it.
alter table public.order_items
  alter column quantity type numeric(10,3) using quantity::numeric;

alter table public.order_items
  add column if not exists sold_by_snapshot    text not null default 'each',
  add column if not exists line_cents_snapshot integer;

-- 3. Photo storage: public bucket the server uploads into (with the service-role key).
-- 2 MB max, photos only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
