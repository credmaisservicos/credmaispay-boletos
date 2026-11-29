-- Network stock: see each unit's balance of the same product and move pieces between units.
-- A product is the same across the network through the catalog link (network_source_product_id / _variant_id).
-- Sending takes the quantity out of the origin at once ("em_transito"); the destination confirms the receipt,
-- or the transfer is cancelled and the quantity goes back. Every step writes stock movements and audit events.

create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  from_store_id uuid not null references public.stores(id),
  to_store_id uuid not null references public.stores(id),
  from_product_id uuid not null,
  from_variant_id uuid,
  to_product_id uuid not null,
  to_variant_id uuid,
  quantity integer not null check (quantity between 1 and 10000),
  status text not null default 'em_transito' check (status in ('em_transito', 'recebida', 'cancelada')),
  note text check (note is null or length(note) <= 280),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  finished_by uuid references auth.users(id),
  finished_at timestamptz,
  constraint stock_transfers_distinct_units check (from_store_id <> to_store_id),
  constraint stock_transfers_from_product_fk foreign key (from_product_id, from_store_id) references public.store_products(id, store_id),
  constraint stock_transfers_to_product_fk foreign key (to_product_id, to_store_id) references public.store_products(id, store_id),
  constraint stock_transfers_from_variant_fk foreign key (from_variant_id, from_product_id) references public.product_variants(id, product_id),
  constraint stock_transfers_to_variant_fk foreign key (to_variant_id, to_product_id) references public.product_variants(id, product_id),
  constraint stock_transfers_variants_pair check ((from_variant_id is null) = (to_variant_id is null)),
  constraint stock_transfers_finished check ((status = 'em_transito') = (finished_at is null and finished_by is null))
);
create index stock_transfers_to_open_idx on public.stock_transfers(to_store_id, created_at) where status = 'em_transito';
create index stock_transfers_from_idx on public.stock_transfers(from_store_id, created_at desc);
alter table public.stock_transfers enable row level security;
revoke all on public.stock_transfers from public, anon, authenticated;
grant select on public.stock_transfers to authenticated;
-- Each unit sees the transfers it sends or receives; the network view goes through store_network_transfers().
create policy stock_transfers_unit_read on public.stock_transfers for select to authenticated
  using ((select private.store_can('estoque_ler'))
    and (from_store_id = (select private.current_store_id()) or to_store_id = (select private.current_store_id())));

alter table public.stock_movements add column transfer_id uuid references public.stock_transfers(id);
alter table public.stock_movements drop constraint stock_movements_reason_check;
alter table public.stock_movements add constraint stock_movements_reason_check
  check (reason in ('entrada','venda','cancelamento','ajuste','perda','devolucao','venda_direta','transferencia_saida','transferencia_entrada'));
alter table public.stock_movements add constraint stock_movements_transfer_ref
  check ((transfer_id is not null) = (reason in ('transferencia_saida','transferencia_entrada')));
create index stock_movements_transfer_idx on public.stock_movements(transfer_id) where transfer_id is not null;
-- One copy per source variation in a product, so the transfer always finds the same variation.
create unique index product_variants_network_copy_idx on public.product_variants(product_id, network_source_variant_id)
  where network_source_variant_id is not null;

-- Same product across the network: the matrix original or any catalog copy of it.
create function private.network_product_key(p_product_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(p.network_source_product_id, p.id) from public.store_products p where p.id = p_product_id
$$;
revoke all on function private.network_product_key(uuid) from public, anon, authenticated, service_role;

-- Moves stock of one unit with a transfer reference; the caller has already checked the network or unit access.
create function private.transfer_stock_move(p_store uuid, p_product uuid, p_variant uuid, p_delta integer, p_reason text, p_transfer uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_qty integer;
begin
  if p_variant is null then
    update public.store_products set stock_qty = stock_qty + p_delta, updated_at = now()
    where id = p_product and store_id = p_store returning stock_qty into v_qty;
  else
    update public.product_variants set stock_qty = stock_qty + p_delta
    where id = p_variant and product_id = p_product and store_id = p_store returning stock_qty into v_qty;
  end if;
  if not found then raise exception 'product not available for stock' using errcode = 'P0002'; end if;
  insert into public.stock_movements(store_id, product_id, variant_id, delta, reason, note, created_by, transfer_id)
  values (p_store, p_product, p_variant, p_delta, p_reason, null, (select auth.uid()), p_transfer);
  return v_qty;
end; $$;
revoke all on function private.transfer_stock_move(uuid, uuid, uuid, integer, text, uuid) from public, anon, authenticated, service_role;

-- Balance of the network products in every unit (tracked stock only), one product per row.
create function public.store_network_stock(p_query text default null, p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_units uuid[];
  v_query text := nullif(left(trim(coalesce(p_query, '')), 80), '');
  v_page integer := least(greatest(coalesce(p_page, 1), 1), 1000);
  v_result jsonb;
begin
  select array_agg(u.store_id) into v_units from private.network_units() u;
  if v_units is null then raise exception 'network administration required' using errcode = '42501'; end if;
  with products as (
    select coalesce(p.network_source_product_id, p.id) as key, p.id, p.store_id, p.name, p.sku, p.stock_qty, p.active
    from public.store_products p
    where p.store_id = any(v_units) and p.track_stock
  ), keys as (
    select k.key, min(k.name) filter (where k.id = k.key) as root_name, min(k.name) as any_name, min(k.sku) as sku
    from products k
    where v_query is null or k.name ilike '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      or k.sku ilike '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    group by k.key
  ), page as (
    select * from keys order by coalesce(root_name, any_name), key limit 20 offset (v_page - 1) * 20
  )
  select jsonb_build_object(
    'page', v_page,
    'total', (select count(*) from keys),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
      'key', pg.key, 'name', coalesce(pg.root_name, pg.any_name), 'sku', pg.sku,
      'units', (select coalesce(jsonb_agg(jsonb_build_object('store_id', p.store_id, 'product_id', p.id, 'active', p.active,
          'stock_qty', case when exists (select 1 from public.product_variants v where v.product_id = p.id and v.active)
            then (select sum(v.stock_qty) from public.product_variants v where v.product_id = p.id and v.active) else p.stock_qty end,
          'variants', (select coalesce(jsonb_agg(jsonb_build_object('key', coalesce(v.network_source_variant_id, v.id), 'variant_id', v.id,
              'attributes', v.attributes, 'sku', v.sku, 'stock_qty', v.stock_qty) order by v.created_at, v.id), '[]'::jsonb)
            from public.product_variants v where v.product_id = p.id and v.active)
        ) order by p.store_id), '[]'::jsonb) from products p where p.key = pg.key)
    ) order by coalesce(pg.root_name, pg.any_name), pg.key) from page pg), '[]'::jsonb)
  ) into v_result;
  return v_result;
end; $$;
revoke all on function public.store_network_stock(text, integer) from public, anon;
grant execute on function public.store_network_stock(text, integer) to authenticated;

-- The network administration sends pieces from one unit to another.
create function public.create_stock_transfer(p_from uuid, p_to uuid, p_product_key uuid, p_variant_key uuid, p_quantity integer, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_from_product uuid; v_to_product uuid; v_from_variant uuid; v_to_variant uuid;
  v_available integer; v_id uuid; v_note text := nullif(left(trim(coalesce(p_note, '')), 280), '');
begin
  if not exists (select 1 from private.network_units() u where u.store_id = p_from)
    or not exists (select 1 from private.network_units() u where u.store_id = p_to) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  if p_from = p_to or p_quantity is null or p_quantity not between 1 and 10000 then raise exception 'invalid transfer' using errcode = '22023'; end if;

  -- Both product rows in one ordered lock, so sends in opposite directions never deadlock.
  perform 1 from public.store_products p
  where p.store_id in (p_from, p_to) and coalesce(p.network_source_product_id, p.id) = p_product_key order by p.id for update;
  select p.id into v_from_product from public.store_products p
  where p.store_id = p_from and p.track_stock and coalesce(p.network_source_product_id, p.id) = p_product_key;
  select p.id into v_to_product from public.store_products p
  where p.store_id = p_to and p.track_stock and coalesce(p.network_source_product_id, p.id) = p_product_key;
  if v_from_product is null or v_to_product is null then raise exception 'product not in both units' using errcode = 'P0002'; end if;

  if p_variant_key is null then
    if exists (select 1 from public.product_variants v where v.product_id in (v_from_product, v_to_product) and v.active) then
      raise exception 'variant required' using errcode = '22023';
    end if;
    select stock_qty into v_available from public.store_products where id = v_from_product;
  else
    select v.id, v.stock_qty into v_from_variant, v_available from public.product_variants v
    where v.product_id = v_from_product and v.active and coalesce(v.network_source_variant_id, v.id) = p_variant_key for update;
    select v.id into v_to_variant from public.product_variants v
    where v.product_id = v_to_product and v.active and coalesce(v.network_source_variant_id, v.id) = p_variant_key for update;
    if v_from_variant is null or v_to_variant is null then raise exception 'variant not in both units' using errcode = 'P0002'; end if;
  end if;
  if v_available < p_quantity then raise exception 'insufficient stock' using errcode = '22023'; end if;

  insert into public.stock_transfers(from_store_id, to_store_id, from_product_id, from_variant_id, to_product_id, to_variant_id, quantity, note, created_by)
  values (p_from, p_to, v_from_product, v_from_variant, v_to_product, v_to_variant, p_quantity, v_note, (select auth.uid()))
  returning id into v_id;
  perform private.transfer_stock_move(p_from, v_from_product, v_from_variant, -p_quantity, 'transferencia_saida', v_id);
  insert into public.audit_events(store_id, actor_id, event_type, details) values
    (p_from, (select auth.uid()), 'stock.transfer_sent', jsonb_build_object('transfer_id', v_id, 'to_store_id', p_to, 'quantity', p_quantity)),
    (p_to, (select auth.uid()), 'stock.transfer_incoming', jsonb_build_object('transfer_id', v_id, 'from_store_id', p_from, 'quantity', p_quantity));
  return v_id;
end; $$;
revoke all on function public.create_stock_transfer(uuid, uuid, uuid, uuid, integer, text) from public, anon;
grant execute on function public.create_stock_transfer(uuid, uuid, uuid, uuid, integer, text) to authenticated;

-- Receive (destination unit with stock permission, or the network administration) or cancel (origin unit or network).
create function public.finish_stock_transfer(p_id uuid, p_action text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_t public.stock_transfers;
  v_network boolean;
  v_unit uuid := (select private.current_store_id());
begin
  if p_action not in ('receber', 'cancelar') then raise exception 'invalid action' using errcode = '22023'; end if;
  select * into v_t from public.stock_transfers where id = p_id for update;
  if not found then raise exception 'transfer not found' using errcode = 'P0002'; end if;
  v_network := exists (select 1 from private.network_units() u where u.store_id = v_t.from_store_id)
    and exists (select 1 from private.network_units() u where u.store_id = v_t.to_store_id);
  if not (v_network or ((select private.store_can('estoque_movimentar'))
      and v_unit = case when p_action = 'receber' then v_t.to_store_id else v_t.from_store_id end)) then
    raise exception 'transfer access required' using errcode = '42501';
  end if;
  if v_t.status <> 'em_transito' then return 'already'; end if;
  if p_action = 'receber' then
    perform private.transfer_stock_move(v_t.to_store_id, v_t.to_product_id, v_t.to_variant_id, v_t.quantity, 'transferencia_entrada', v_t.id);
  else
    perform private.transfer_stock_move(v_t.from_store_id, v_t.from_product_id, v_t.from_variant_id, v_t.quantity, 'transferencia_entrada', v_t.id);
  end if;
  update public.stock_transfers set status = case when p_action = 'receber' then 'recebida' else 'cancelada' end,
    finished_by = (select auth.uid()), finished_at = now() where id = p_id;
  insert into public.audit_events(store_id, actor_id, event_type, details)
  values (case when p_action = 'receber' then v_t.to_store_id else v_t.from_store_id end, (select auth.uid()),
    case when p_action = 'receber' then 'stock.transfer_received' else 'stock.transfer_cancelled' end,
    jsonb_build_object('transfer_id', v_t.id, 'quantity', v_t.quantity));
  return 'ok';
end; $$;
revoke all on function public.finish_stock_transfer(uuid, text) from public, anon;
grant execute on function public.finish_stock_transfer(uuid, text) to authenticated;

-- Transfers of the network for the administration screen (latest first).
create function public.store_network_transfers(p_status text default null, p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_units uuid[]; v_page integer := least(greatest(coalesce(p_page, 1), 1), 1000);
begin
  select array_agg(u.store_id) into v_units from private.network_units() u;
  if v_units is null then raise exception 'network administration required' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('em_transito', 'recebida', 'cancelada') then raise exception 'invalid status' using errcode = '22023'; end if;
  return jsonb_build_object('page', v_page, 'items', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc, x.id) from (
    select t.id, t.from_store_id, t.to_store_id, t.quantity, t.status, t.note, t.created_at, t.finished_at,
      p.name as product_name, v.attributes as variant_attributes
    from public.stock_transfers t
    join public.store_products p on p.id = t.from_product_id
    left join public.product_variants v on v.id = t.from_variant_id
    where t.from_store_id = any(v_units) and t.to_store_id = any(v_units) and (p_status is null or t.status = p_status)
    order by t.created_at desc, t.id limit 30 offset (v_page - 1) * 30) x), '[]'::jsonb));
end; $$;
revoke all on function public.store_network_transfers(text, integer) from public, anon;
grant execute on function public.store_network_transfers(text, integer) to authenticated;

-- Transfer and counter-sale movements are reversed only by their own flow (cancel the transfer, after-sale).
create or replace function private.reverse_stock_movement(p_id uuid, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v public.stock_movements; v_qty integer; v_new integer;
begin
  if not (select private.store_can('vender')) or (select private.current_store_id()) is null then raise exception 'store selling access required' using errcode = '42501'; end if;
  -- Product first, as in sale/adjust_stock; then movement. All stock writers serialize on this product.
  perform 1 from public.store_products p where p.id = (select m.product_id from public.stock_movements m where m.id = p_id and m.store_id = (select private.current_store_id())) for update;
  select * into v from public.stock_movements where id = p_id and store_id = (select private.current_store_id()) for update;
  if not found then raise exception 'movement access denied' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 250 then raise exception 'reason required' using errcode = '22023'; end if;
  if v.sale_id is not null or v.retail_sale_id is not null or v.transfer_id is not null or v.reversal_of is not null
    or exists(select 1 from public.stock_movements where reversal_of = v.id) then
    raise exception 'movement cannot be reversed' using errcode = '55000'; end if;
  if v.variant_id is null then select stock_qty into v_qty from public.store_products where id = v.product_id;
  else select stock_qty into v_qty from public.product_variants where id = v.variant_id for update; end if;
  v_new := v_qty - v.delta;
  if v_new < 0 or v_new > 1000000 then raise exception 'reversal would invalidate stock balance' using errcode = '22023'; end if;
  if v.variant_id is null then update public.store_products set stock_qty = v_new, updated_at = now() where id = v.product_id;
  else update public.product_variants set stock_qty = v_new where id = v.variant_id; end if;
  insert into public.stock_movements(store_id,product_id,variant_id,delta,reason,note,created_by,reversal_of)
    values (v.store_id,v.product_id,v.variant_id,-v.delta,'ajuste','Estorno: ' || trim(p_reason),(select auth.uid()),v.id);
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v.store_id,(select auth.uid()),'stock.reversed',jsonb_build_object('movement_id',v.id,'delta',-v.delta,'stock_qty',v_new,'reason',trim(p_reason)));
  return v_new;
end; $$;
revoke all on function private.reverse_stock_movement(uuid, text) from public, anon, authenticated, service_role;
