-- Products and inventory for the store panel: niche, category, attributes, variants, photos and stock.
-- Stock changes only through adjust_stock() and the sale triggers, each one leaving a movement row.

-- 1. Store segments: five new niches (colchoes, cosmeticos, esportes, instrumentos, pet).
do $$
declare v_name text;
begin
  for v_name in select c.conname from pg_constraint c
    where c.conrelid = 'public.stores'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%segment%' and pg_get_constraintdef(c.oid) like '%otica%'
  loop
    execute format('alter table public.stores drop constraint %I', v_name);
  end loop;
end $$;
alter table public.stores add constraint stores_segment_check check (segment is null or segment in (
  'otica', 'moveis', 'colchoes', 'eletro', 'celulares', 'informatica', 'roupas', 'calcados', 'joias', 'cosmeticos',
  'materiais_construcao', 'motos_bicicletas', 'auto_pecas', 'esportes', 'instrumentos', 'pet', 'saude', 'beleza',
  'educacao', 'servicos', 'outro'));

-- 2. Product columns. Existing products keep stock control off (they had no stock before).
alter table public.store_products
  add column kind text not null default 'product' check (kind in ('product', 'service')),
  add column niche text check (niche is null or niche in (
    'otica', 'moveis', 'colchoes', 'eletro', 'celulares', 'informatica', 'roupas', 'calcados', 'joias', 'cosmeticos',
    'materiais_construcao', 'motos_bicicletas', 'auto_pecas', 'esportes', 'instrumentos', 'pet', 'saude', 'beleza',
    'educacao', 'servicos')),
  add column category text check (category is null or length(category) between 1 and 80),
  add column brand text check (brand is null or length(brand) between 1 and 80),
  add column sku text check (sku is null or length(sku) between 1 and 60),
  add column barcode text check (barcode is null or barcode ~ '^[0-9A-Za-z-]{4,40}$'),
  add column description text check (description is null or length(description) <= 2000),
  add column cost_cents bigint check (cost_cents is null or cost_cents between 0 and 99999999999),
  add column unit text not null default 'un' check (unit in ('un', 'par', 'kit', 'm', 'm2', 'kg', 'caixa', 'saco', 'lata', 'litro', 'sessao', 'hora', 'mes')),
  add column attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object' and pg_column_size(attributes) <= 8192),
  add column track_stock boolean not null default false,
  add column stock_qty integer not null default 0 check (stock_qty between -1000000 and 1000000),
  add column min_stock integer not null default 0 check (min_stock between 0 and 1000000),
  add column photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 6),
  add constraint store_products_service_no_stock check (kind = 'product' or not track_stock),
  -- Photo paths: <store_id>/<folder uuid>/<file uuid>.<ext>, always in the folder of the product's store.
  add constraint store_products_photos_in_store check (cardinality(photo_paths) = 0 or array_to_string(photo_paths, '|') ~ (
    '^' || store_id::text || '/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)(\|' || store_id::text || '/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp))*$')),
  add constraint store_products_id_store_key unique (id, store_id);
alter table public.store_products alter column track_stock set default true;
create unique index store_products_sku_key on public.store_products (store_id, lower(sku)) where sku is not null;
create index store_products_category_idx on public.store_products (store_id, category);

-- Stock is never written directly: no insert/update privilege on stock_qty (adjust_stock() and triggers only).
-- Policies are unchanged: everyone in the store reads, only the store admin writes.
revoke insert, update on public.store_products from authenticated;
grant insert (store_id, name, price_cents, entry_cents, installment_count, payment_frequency, active, created_by, updated_at,
  kind, niche, category, brand, sku, barcode, description, cost_cents, unit, attributes, track_stock, min_stock, photo_paths)
  on public.store_products to authenticated;
grant update (name, price_cents, entry_cents, installment_count, payment_frequency, active, updated_at,
  kind, niche, category, brand, sku, barcode, description, cost_cents, unit, attributes, track_stock, min_stock, photo_paths)
  on public.store_products to authenticated;

-- 3. Variants (size, color, storage...). Same visibility as the product; the composite key keeps the store.
create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  product_id uuid not null,
  attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object' and pg_column_size(attributes) <= 2048),
  sku text check (sku is null or length(sku) between 1 and 60),
  stock_qty integer not null default 0 check (stock_qty between -1000000 and 1000000),
  price_cents bigint check (price_cents is null or price_cents between 1 and 99999999999),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint product_variants_product_fk foreign key (product_id, store_id) references public.store_products (id, store_id),
  constraint product_variants_id_product_key unique (id, product_id)
);
create index product_variants_product_idx on public.product_variants (product_id, active);
create index product_variants_store_idx on public.product_variants (store_id);
alter table public.product_variants enable row level security;
revoke all on public.product_variants from anon, authenticated;
grant select on public.product_variants to authenticated;
grant insert (store_id, product_id, attributes, sku, price_cents, active) on public.product_variants to authenticated;
grant update (attributes, sku, price_cents, active) on public.product_variants to authenticated;
create policy product_variants_read on public.product_variants for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));
create policy product_variants_insert on public.product_variants for insert to authenticated
  with check (store_id = (select private.current_store_id()) and (select private.is_store_admin()));
create policy product_variants_update on public.product_variants for update to authenticated
  using (store_id = (select private.current_store_id()) and (select private.is_store_admin()))
  with check (store_id = (select private.current_store_id()) and (select private.is_store_admin()));

-- 4. Stock movements: read-only for the store and the operators; written by functions only.
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  product_id uuid not null,
  variant_id uuid,
  delta integer not null check (delta <> 0 and delta between -100000 and 100000),
  reason text not null check (reason in ('entrada', 'venda', 'cancelamento', 'ajuste', 'perda', 'devolucao')),
  note text check (note is null or length(note) <= 280),
  sale_id uuid references public.sales(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint stock_movements_product_fk foreign key (product_id, store_id) references public.store_products (id, store_id),
  constraint stock_movements_variant_fk foreign key (variant_id, product_id) references public.product_variants (id, product_id),
  constraint stock_movements_sale_reason check ((sale_id is not null) = (reason in ('venda', 'cancelamento')))
);
create index stock_movements_store_idx on public.stock_movements (store_id, created_at desc);
create index stock_movements_product_idx on public.stock_movements (product_id, created_at desc);
-- One 'venda' and at most one 'cancelamento' per sale.
create unique index stock_movements_sale_key on public.stock_movements (sale_id, reason) where sale_id is not null;
alter table public.stock_movements enable row level security;
revoke all on public.stock_movements from anon, authenticated;
grant select on public.stock_movements to authenticated;
create policy stock_movements_read on public.stock_movements for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- 5. Manual movement: entry, adjustment, loss or return. Store admin or staff who sells, in the own store.
create or replace function public.adjust_stock(p_product_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_track boolean;
  v_qty integer;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_store is null or not (select private.store_can('vender')) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('entrada', 'ajuste', 'perda', 'devolucao') then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000
    or (p_reason in ('entrada', 'devolucao') and p_delta < 0) or (p_reason = 'perda' and p_delta > 0) then
    raise exception 'invalid quantity' using errcode = '22023';
  end if;
  if length(coalesce(v_note, '')) > 280 then raise exception 'note too long' using errcode = '22023'; end if;

  select p.track_stock into v_track from public.store_products p
  where p.id = p_product_id and p.store_id = v_store for update;
  if not found then raise exception 'product not found' using errcode = 'P0002'; end if;
  if not v_track then raise exception 'stock not tracked' using errcode = '22023'; end if;

  if p_variant_id is null then
    if exists (select 1 from public.product_variants v where v.product_id = p_product_id and v.active) then
      raise exception 'variant required' using errcode = '22023';
    end if;
    update public.store_products set stock_qty = stock_qty + p_delta, updated_at = now()
    where id = p_product_id returning stock_qty into v_qty;
  else
    update public.product_variants set stock_qty = stock_qty + p_delta
    where id = p_variant_id and product_id = p_product_id and store_id = v_store returning stock_qty into v_qty;
    if not found then raise exception 'variant not found' using errcode = 'P0002'; end if;
  end if;

  insert into public.stock_movements (store_id, product_id, variant_id, delta, reason, note, created_by)
  values (v_store, p_product_id, p_variant_id, p_delta, p_reason, v_note, (select auth.uid()));
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'stock.adjusted', jsonb_build_object('product_id', p_product_id, 'variant_id', p_variant_id,
    'delta', p_delta, 'reason', p_reason, 'stock_qty', v_qty));
  return v_qty;
end; $$;
revoke all on function public.adjust_stock(uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.adjust_stock(uuid, uuid, integer, text, text) to authenticated;

-- 6. Product sold in an application. The composite keys keep product and variant in the same store and product.
alter table public.applications
  add column product_id uuid,
  add column variant_id uuid,
  add constraint applications_product_fk foreign key (product_id, store_id) references public.store_products (id, store_id),
  add constraint applications_variant_fk foreign key (variant_id, product_id) references public.product_variants (id, product_id),
  add constraint applications_variant_needs_product check (variant_id is null or product_id is not null);
create index applications_product_idx on public.applications (product_id) where product_id is not null;
grant update (product_id, variant_id) on public.applications to authenticated;

-- 7. Sale of a product with stock control: one unit out of the variant (if any) or the product.
-- Stock may go negative, and an error here never blocks the sale.
create or replace function private.sales_stock_out()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_product uuid; v_variant uuid; v_track boolean;
begin
  select a.product_id, a.variant_id into v_product, v_variant from public.applications a where a.id = new.application_id;
  if v_product is null then return new; end if;
  begin
    select p.track_stock into v_track from public.store_products p where p.id = v_product for update;
    if not coalesce(v_track, false) then return new; end if;
    insert into public.stock_movements (store_id, product_id, variant_id, delta, reason, sale_id, created_by)
    values (new.store_id, v_product, v_variant, -1, 'venda', new.id, new.created_by)
    on conflict (sale_id, reason) where sale_id is not null do nothing;
    if not found then return new; end if;
    if v_variant is not null then
      update public.product_variants set stock_qty = stock_qty - 1 where id = v_variant;
    else
      update public.store_products set stock_qty = stock_qty - 1, updated_at = now() where id = v_product;
    end if;
  exception when others then
    raise warning 'stock not updated for sale %: %', new.id, sqlerrm;
  end;
  return new;
end; $$;
create trigger sales_stock_out after insert on public.sales
  for each row execute function private.sales_stock_out();

-- A cancelled sale returns the unit (only once, and only if the sale took it out).
create or replace function private.sales_stock_return()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_out public.stock_movements;
begin
  select * into v_out from public.stock_movements m where m.sale_id = new.id and m.reason = 'venda';
  if not found then return new; end if;
  begin
    perform 1 from public.store_products p where p.id = v_out.product_id for update;
    insert into public.stock_movements (store_id, product_id, variant_id, delta, reason, sale_id, created_by)
    values (v_out.store_id, v_out.product_id, v_out.variant_id, 1, 'cancelamento', new.id, (select auth.uid()))
    on conflict (sale_id, reason) where sale_id is not null do nothing;
    if not found then return new; end if;
    if v_out.variant_id is not null then
      update public.product_variants set stock_qty = stock_qty + 1 where id = v_out.variant_id;
    else
      update public.store_products set stock_qty = stock_qty + 1, updated_at = now() where id = v_out.product_id;
    end if;
  exception when others then
    raise warning 'stock not returned for sale %: %', new.id, sqlerrm;
  end;
  return new;
end; $$;
create trigger sales_stock_return after update of status on public.sales
  for each row when (new.status = 'cancelled' and old.status <> 'cancelled')
  execute function private.sales_stock_return();

-- 8. Product photos: public bucket (catalog images are not sensitive); writes only by the store admin
-- in the folder of the own store (same rule as store-logos).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-photos', 'product-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy product_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'product-photos' and ((select private.is_operator()) or (storage.foldername(name))[1] = (select private.current_store_id())::text));
create policy product_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-photos' and (storage.foldername(name))[1] = (select private.current_store_id())::text and (select private.is_store_admin()));
create policy product_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'product-photos' and (storage.foldername(name))[1] = (select private.current_store_id())::text and (select private.is_store_admin()))
  with check (bucket_id = 'product-photos' and (storage.foldername(name))[1] = (select private.current_store_id())::text and (select private.is_store_admin()));
create policy product_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-photos' and (storage.foldername(name))[1] = (select private.current_store_id())::text and (select private.is_store_admin()));

-- 9. Public store page: also the main photo and the category.
drop function if exists public.public_store_products(text);
create function public.public_store_products(p_slug text)
returns table (name text, price_cents bigint, entry_cents bigint, installment_count integer, payment_frequency text, category text, photo_path text)
language sql stable security definer set search_path = '' as $$
  select p.name, p.price_cents, p.entry_cents, p.installment_count, p.payment_frequency, p.category, p.photo_paths[1]
  from public.store_products p join public.stores s on s.id = p.store_id
  where s.slug = lower(p_slug) and s.active and p.active order by p.name limit 60
$$;
revoke all on function public.public_store_products(text) from public;
grant execute on function public.public_store_products(text) to anon, authenticated;
