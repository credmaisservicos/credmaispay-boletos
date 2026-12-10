-- Cellular devices are tracked by IMEI and reserved only for stores in this niche.
alter table public.store_products
  add column imei_tracked boolean not null default false;

grant insert (imei_tracked), update (imei_tracked) on public.store_products to authenticated;

create table public.store_phone_units (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  product_id uuid not null,
  variant_id uuid,
  imei_primary text not null check (imei_primary ~ '^[0-9]{15}$'),
  imei_secondary text check (imei_secondary is null or imei_secondary ~ '^[0-9]{15}$'),
  reserved_application_id uuid references public.applications(id),
  sale_id uuid unique references public.sales(id),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  constraint store_phone_units_product_fk foreign key (product_id, store_id)
    references public.store_products(id, store_id),
  constraint store_phone_units_variant_fk foreign key (variant_id, product_id)
    references public.product_variants(id, product_id),
  constraint store_phone_units_distinct_imeis check (imei_secondary is null or imei_secondary <> imei_primary),
  constraint store_phone_units_reserved_sale_exclusive check (reserved_application_id is null or sale_id is null)
);
create unique index store_phone_units_imei_primary_key on public.store_phone_units(store_id, imei_primary);
create unique index store_phone_units_imei_secondary_key on public.store_phone_units(store_id, imei_secondary) where imei_secondary is not null;
create unique index store_phone_units_one_reservation_per_application on public.store_phone_units(reserved_application_id)
  where reserved_application_id is not null;
create index store_phone_units_available_idx on public.store_phone_units(store_id, product_id, variant_id)
  where sale_id is null;

alter table public.store_phone_units enable row level security;
revoke all on public.store_phone_units from anon, authenticated;
grant select on public.store_phone_units to authenticated;
create policy store_phone_units_read on public.store_phone_units for select to authenticated
  using (store_id = (select private.current_store_id())
    and (select private.store_can('produtos_editar')));

alter table public.applications add column phone_unit_id uuid references public.store_phone_units(id);

create function private.clear_mismatched_application_phone_unit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.phone_unit_id is not null and (new.product_id is distinct from old.product_id
    or new.variant_id is distinct from old.variant_id) then
    update public.store_phone_units set reserved_application_id=null
      where id=old.phone_unit_id and reserved_application_id=old.id and sale_id is null;
    new.phone_unit_id:=null;
  end if;
  return new;
end; $$;
create trigger applications_clear_mismatched_phone_unit before update of product_id,variant_id
  on public.applications for each row execute function private.clear_mismatched_application_phone_unit();
revoke all on function private.clear_mismatched_application_phone_unit() from public,anon,authenticated;

create or replace function private.guard_imei_tracked_product()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.imei_tracked then
    if new.kind <> 'product' or not new.track_stock
      or not exists (select 1 from public.stores s where s.id = new.store_id and s.segment = 'celulares') then
      raise exception 'IMEI control is only available for stocked cellular products' using errcode = '22023';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.imei_tracked is distinct from new.imei_tracked then
    if new.imei_tracked and exists (select 1 from public.applications a where a.product_id = old.id
      and a.status in ('submitted','in_review','needs_information','approved')) then
      raise exception 'resolve open applications before enabling IMEI control' using errcode = '55000';
    end if;
    if not new.imei_tracked and (exists (select 1 from public.store_phone_units u where u.product_id = old.id)
      or exists (select 1 from public.applications a where a.product_id = old.id and a.phone_unit_id is not null)) then
      raise exception 'IMEI control cannot be disabled after registering devices' using errcode = '55000';
    end if;
    if new.imei_tracked and exists (select 1 from public.stock_transfers t where t.status='em_transito'
      and (t.from_product_id=old.id or t.to_product_id=old.id)) then
      raise exception 'finish stock transfers before enabling IMEI control' using errcode = '55000';
    end if;
  end if;
  if new.imei_tracked and (tg_op = 'INSERT' or not coalesce(old.imei_tracked,false))
    and (new.stock_qty <> 0 or exists(select 1 from public.product_variants v where v.product_id=new.id and v.stock_qty<>0)) then
    raise exception 'set product and variant stock to zero before enabling IMEI control' using errcode='55000';
  end if;
  return new;
end; $$;
create trigger store_products_guard_imei before insert or update of imei_tracked, kind, track_stock, store_id
  on public.store_products for each row execute function private.guard_imei_tracked_product();
revoke all on function private.guard_imei_tracked_product() from public, anon, authenticated;

-- Network transfers move quantities without moving a serialized device. Keep them
-- unavailable for tracked products; the activation guard above handles open transfers.
create function private.guard_imei_stock_transfer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.store_products p where p.id in (new.from_product_id,new.to_product_id) and p.imei_tracked) then
    raise exception 'IMEI tracked devices cannot use quantity-only stock transfers' using errcode='55000';
  end if;
  return new;
end; $$;
create trigger stock_transfers_guard_imei before insert or update of from_product_id,to_product_id
  on public.stock_transfers for each row execute function private.guard_imei_stock_transfer();
revoke all on function private.guard_imei_stock_transfer() from public,anon,authenticated;

-- Cellular stores sell through credit proposals only. Reject the separate cash-sale
-- flow at its database boundary, even when called directly instead of from the UI.
create function private.block_cellular_retail_sale()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.stores s where s.id=new.store_id and s.segment='celulares') then
    raise exception 'cellular stores must sell through credit proposals' using errcode='55000';
  end if;
  return new;
end; $$;
create trigger store_retail_sales_block_cellular before insert on public.store_retail_sales
  for each row execute function private.block_cellular_retail_sale();
revoke all on function private.block_cellular_retail_sale() from public,anon,authenticated;

-- Keep the existing catalog RPC and add the niche-scoped setting.
-- This RPC is owned by supabase_admin in Supabase; the release runner may have
-- switched to postgres, so restore the migration session role for replacement.
reset role;
create or replace function public.save_store_product(p_product_id uuid, p_values jsonb, p_variants jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_id uuid;
  v_existing uuid[];
  v jsonb;
  v_new uuid;
  v_created jsonb := '[]'::jsonb;
  v_index integer := 0;
begin
  if not (select private.is_operator()) and not (select private.store_can('produtos_editar')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if jsonb_typeof(p_values) is distinct from 'object' or jsonb_typeof(coalesce(p_variants, '[]'::jsonb)) is distinct from 'array' then
    raise exception 'invalid product' using errcode = '22023';
  end if;
  if p_product_id is null then
    insert into public.store_products (store_id, created_by, kind, niche, category, name, brand, sku, barcode, unit, description,
      price_cents, cost_cents, entry_cents, installment_count, payment_frequency, attributes, track_stock, min_stock, photo_paths, imei_tracked)
    values (v_store, (select auth.uid()), p_values->>'kind', p_values->>'niche', p_values->>'category', p_values->>'name', p_values->>'brand',
      p_values->>'sku', p_values->>'barcode', p_values->>'unit', p_values->>'description', (p_values->>'price_cents')::bigint,
      (p_values->>'cost_cents')::bigint, (p_values->>'entry_cents')::bigint, (p_values->>'installment_count')::integer,
      p_values->>'payment_frequency', p_values->'attributes', (p_values->>'track_stock')::boolean, (p_values->>'min_stock')::integer,
      array(select jsonb_array_elements_text(coalesce(p_values->'photo_paths', '[]'::jsonb))), coalesce((p_values->>'imei_tracked')::boolean, false))
    returning id into v_id;
  else
    update public.store_products set kind = p_values->>'kind', niche = p_values->>'niche', category = p_values->>'category',
      name = p_values->>'name', brand = p_values->>'brand', sku = p_values->>'sku', barcode = p_values->>'barcode', unit = p_values->>'unit',
      description = p_values->>'description', price_cents = (p_values->>'price_cents')::bigint, cost_cents = (p_values->>'cost_cents')::bigint,
      entry_cents = (p_values->>'entry_cents')::bigint, installment_count = (p_values->>'installment_count')::integer,
      payment_frequency = p_values->>'payment_frequency', attributes = p_values->'attributes', track_stock = (p_values->>'track_stock')::boolean,
      min_stock = (p_values->>'min_stock')::integer, photo_paths = array(select jsonb_array_elements_text(coalesce(p_values->'photo_paths', '[]'::jsonb))),
      imei_tracked = coalesce((p_values->>'imei_tracked')::boolean, imei_tracked), updated_at = now()
    where id = p_product_id and store_id = v_store returning id into v_id;
    if v_id is null then raise exception 'product not found' using errcode = 'P0002'; end if;
  end if;

  select coalesce(array_agg(id), '{}') into v_existing from public.product_variants where product_id = v_id;
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    if v->>'id' is not null and not ((v->>'id')::uuid = any (v_existing)) then
      raise exception 'variant does not belong to product' using errcode = '22023';
    end if;
  end loop;
  update public.product_variants set active = false
  where product_id = v_id and active and id <> all (coalesce(array(select (x->>'id')::uuid from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) x where x->>'id' is not null), '{}'));
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    if v->>'id' is not null then
      update public.product_variants set attributes = v->'attributes', sku = v->>'sku', price_cents = (v->>'price_cents')::bigint, active = true
      where id = (v->>'id')::uuid and product_id = v_id;
    else
      insert into public.product_variants (store_id, product_id, attributes, sku, price_cents, active)
      values (v_store, v_id, v->'attributes', v->>'sku', (v->>'price_cents')::bigint, true) returning id into v_new;
      v_created := v_created || jsonb_build_object('index', v_index, 'id', v_new);
    end if;
    v_index := v_index + 1;
  end loop;
  return jsonb_build_object('id', v_id, 'created_variants', v_created);
end $$;
set local role postgres;

create or replace function public.register_store_phone_unit(p_product_id uuid, p_variant_id uuid, p_imei_primary text, p_imei_secondary text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_primary text := regexp_replace(coalesce(p_imei_primary, ''), '\D', '', 'g');
  v_secondary text := nullif(regexp_replace(coalesce(p_imei_secondary, ''), '\D', '', 'g'), '');
  v_unit uuid;
  v_lock text;
begin
  if v_store is null or not (select private.store_can('produtos_editar')) then raise exception 'store access required' using errcode = '42501'; end if;
  if length(v_primary) <> 15 or (v_secondary is not null and length(v_secondary) <> 15)
    or (v_secondary is not null and v_primary = v_secondary) then
    raise exception 'invalid IMEI' using errcode = '22023';
  end if;
  for v_lock in select distinct x from unnest(array[v_primary,v_secondary]) x where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtextextended(v_lock, 0));
  end loop;
  perform 1 from public.store_products p where p.id = p_product_id and p.store_id = v_store
    and p.imei_tracked and p.track_stock and p.kind = 'product' for update;
  if not found or not exists (select 1 from public.stores s where s.id = v_store and s.segment = 'celulares') then
    raise exception 'IMEI tracking is not enabled for this product' using errcode = '22023';
  end if;
  if p_variant_id is not null and not exists (select 1 from public.product_variants v where v.id = p_variant_id
    and v.product_id = p_product_id and v.store_id = v_store and v.active) then
    raise exception 'variant not found' using errcode = '22023';
  end if;
  if p_variant_id is null and exists(select 1 from public.product_variants v where v.product_id=p_product_id and v.active) then
    raise exception 'variant required' using errcode='22023';
  end if;
  if exists (select 1 from public.store_phone_units u
    where u.imei_primary in (v_primary, v_secondary) or u.imei_secondary in (v_primary, v_secondary)) then
    raise exception 'IMEI already registered' using errcode = '23505';
  end if;
  insert into public.store_phone_units(store_id, product_id, variant_id, imei_primary, imei_secondary, created_by)
  values(v_store, p_product_id, p_variant_id, v_primary, v_secondary, (select auth.uid())) returning id into v_unit;
  if p_variant_id is null then
    update public.store_products set stock_qty=stock_qty+1,updated_at=now() where id=p_product_id and store_id=v_store;
  else
    update public.product_variants set stock_qty=stock_qty+1 where id=p_variant_id and product_id=p_product_id and store_id=v_store;
  end if;
  insert into public.stock_movements(store_id,product_id,variant_id,delta,reason,note,created_by)
  values(v_store,p_product_id,p_variant_id,1,'entrada','Unidade cadastrada por IMEI',(select auth.uid()));
  return v_unit;
end; $$;
revoke all on function public.register_store_phone_unit(uuid, uuid, text, text) from public, anon;
grant execute on function public.register_store_phone_unit(uuid, uuid, text, text) to authenticated;

create function public.available_phone_units(p_product_ids uuid[], p_application_id uuid default null)
returns table(id uuid, product_id uuid, variant_id uuid, imei_suffix text, reserved_by_application boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_store is null or not (select private.store_can('propostas_criar')) then raise exception 'store access required' using errcode = '42501'; end if;
  if coalesce(cardinality(p_product_ids),0) > 200 then raise exception 'too many products' using errcode = '22023'; end if;
  if p_application_id is not null and not exists (select 1 from public.applications a where a.id=p_application_id and a.store_id=v_store
    and a.status in ('draft','needs_information')) then raise exception 'application not editable' using errcode = '42501'; end if;
  return query
    select u.id, u.product_id, u.variant_id,
      right(u.imei_primary,4) || case when u.imei_secondary is null then '' else ' / ' || right(u.imei_secondary,4) end,
      u.reserved_application_id=p_application_id
    from public.store_phone_units u
    join public.store_products p on p.id=u.product_id and p.store_id=u.store_id and p.imei_tracked
    where u.store_id=v_store and u.product_id=any(coalesce(p_product_ids,'{}'::uuid[])) and u.sale_id is null
      and (u.reserved_application_id is null or u.reserved_application_id=p_application_id or exists (
        select 1 from public.applications a where a.id=u.reserved_application_id and a.store_id=v_store
          and (a.status in ('rejected','cancelled','expired','sale_completed') or (a.status='approved' and exists (
            select 1 from public.application_decisions d where d.application_id=a.id and d.action='approved'
              and d.valid_until<v_today and d.created_at=(select max(dx.created_at) from public.application_decisions dx where dx.application_id=a.id and dx.action='approved'))))
      ))
    order by p.name,u.imei_primary limit 5000;
end; $$;
revoke all on function public.available_phone_units(uuid[],uuid) from public, anon;
grant execute on function public.available_phone_units(uuid[],uuid) to authenticated;

create function public.set_application_phone_unit(p_application_id uuid, p_phone_unit_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_app public.applications; v_old uuid;
begin
  if v_store is null or not ((select private.store_can('propostas_criar')) or (select private.store_can('propostas_complementar'))) then raise exception 'store access required' using errcode='42501'; end if;
  select * into v_app from public.applications where id=p_application_id and store_id=v_store and status in ('draft','needs_information') for update;
  if not found then raise exception 'application not editable' using errcode='P0S01'; end if;
  if not exists(select 1 from public.stores s where s.id=v_store and s.segment='celulares') then
    if p_phone_unit_id is not null then raise exception 'IMEI selection is only available for cellular stores' using errcode='42501'; end if;
  end if;
  if exists(select 1 from public.store_products p where p.id=v_app.product_id and p.store_id=v_store and p.imei_tracked) then
    -- A draft may be saved before the seller chooses an IMEI. Submission enforces it.
    null;
  elsif p_phone_unit_id is not null then raise exception 'this product does not use IMEI tracking' using errcode='22023';
  end if;
  if p_phone_unit_id is not null and not exists(select 1 from public.store_phone_units u where u.id=p_phone_unit_id
    and u.store_id=v_store and u.product_id=v_app.product_id and u.variant_id is not distinct from v_app.variant_id and u.sale_id is null
    and (u.reserved_application_id is null or u.reserved_application_id=p_application_id or exists(
      select 1 from public.applications a where a.id=u.reserved_application_id and a.store_id=v_store
        and (a.status in ('rejected','cancelled','expired','sale_completed') or (a.status='approved' and exists (
          select 1 from public.application_decisions d where d.application_id=a.id and d.action='approved' and d.valid_until<(now() at time zone 'America/Sao_Paulo')::date
            and d.created_at=(select max(dx.created_at) from public.application_decisions dx where dx.application_id=a.id and dx.action='approved'))))
    ))) then raise exception 'IMEI is unavailable or does not match the selected product variation' using errcode='P0I02'; end if;
  v_old:=v_app.phone_unit_id;
  if v_old is distinct from p_phone_unit_id then
    if v_old is not null then update public.store_phone_units set reserved_application_id=null where id=v_old and reserved_application_id=p_application_id and sale_id is null; end if;
    update public.applications set phone_unit_id=p_phone_unit_id,updated_at=now() where id=p_application_id;
  end if;
end; $$;
revoke all on function public.set_application_phone_unit(uuid,uuid) from public,anon;
grant execute on function public.set_application_phone_unit(uuid,uuid) to authenticated;

create or replace function public.adjust_stock(p_product_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('estoque_movimentar')) then raise exception 'store access required' using errcode = '42501'; end if;
  if exists(select 1 from public.store_products p where p.id=p_product_id and p.store_id=(select private.current_store_id()) and p.imei_tracked) then
    raise exception 'manage this stock by registering or reserving each IMEI' using errcode='55000';
  end if;
  return private.adjust_stock(p_product_id,p_variant_id,p_delta,p_reason,p_note);
end; $$;

create or replace function public.reverse_stock_movement(p_id uuid, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_product uuid;
begin
  if not (select private.store_can('estoque_movimentar')) then raise exception 'store selling access required' using errcode = '42501'; end if;
  select product_id into v_product from public.stock_movements where id=p_id and store_id=(select private.current_store_id());
  if exists(select 1 from public.store_products p where p.id=v_product and p.imei_tracked) then
    raise exception 'IMEI stock movements cannot be reversed individually' using errcode='55000';
  end if;
  return private.reverse_stock_movement(p_id,p_reason);
end; $$;

create function private.reserve_application_phone_unit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_unit public.store_phone_units; v_reserved public.applications; v_valid_until date; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if new.status='submitted' and old.status is distinct from new.status then
    if exists(select 1 from public.store_products p join public.stores s on s.id=p.store_id
      where p.id=new.product_id and p.store_id=new.store_id and p.imei_tracked and s.segment='celulares') then
      if new.phone_unit_id is null then raise exception 'select an IMEI for this cellular product' using errcode='P0I01'; end if;
      select * into v_unit from public.store_phone_units u where u.id=new.phone_unit_id and u.store_id=new.store_id
        and u.product_id=new.product_id and u.variant_id is not distinct from new.variant_id for update;
      if not found or v_unit.sale_id is not null then raise exception 'IMEI is unavailable or does not match the product' using errcode='P0I02'; end if;
      if v_unit.reserved_application_id is not null and v_unit.reserved_application_id<>new.id then
        select a.* into v_reserved from public.applications a where a.id=v_unit.reserved_application_id and a.store_id=new.store_id;
        if not found then raise exception 'IMEI reservation conflict' using errcode='P0I02'; end if;
        if v_reserved.status='approved' then
          select d.valid_until into v_valid_until from public.application_decisions d where d.application_id=v_reserved.id and d.action='approved'
            order by d.created_at desc,d.id desc limit 1;
        end if;
        if v_reserved.status not in ('rejected','cancelled','expired','sale_completed')
          and not (v_reserved.status='approved' and coalesce(v_valid_until<v_today,false)) then
          raise exception 'IMEI is already reserved' using errcode='P0I02';
        end if;
      end if;
      update public.store_phone_units set reserved_application_id=new.id where id=v_unit.id;
    elsif new.phone_unit_id is not null then
      raise exception 'IMEI selected for a product without IMEI control' using errcode='22023';
    end if;
  end if;
  return new;
end; $$;
create trigger applications_reserve_phone_unit before update of status on public.applications
  for each row execute function private.reserve_application_phone_unit();
revoke all on function private.reserve_application_phone_unit() from public,anon,authenticated;

create function private.release_application_phone_unit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('rejected','cancelled','expired') and old.status is distinct from new.status then
    update public.store_phone_units set reserved_application_id=null
      where reserved_application_id=new.id and sale_id is null;
  end if;
  return new;
end; $$;
create trigger applications_release_phone_unit after update of status on public.applications
  for each row execute function private.release_application_phone_unit();
revoke all on function private.release_application_phone_unit() from public,anon,authenticated;

create function private.sell_reserved_phone_unit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_app public.applications; v_unit public.store_phone_units;
begin
  select * into v_app from public.applications where id=new.application_id and store_id=new.store_id;
  if not found or v_app.phone_unit_id is null then
    if exists(select 1 from public.store_products p where p.id=v_app.product_id and p.store_id=new.store_id and p.imei_tracked) then
      raise exception 'cellular sale requires a reserved IMEI' using errcode='P0I01';
    end if;
    return new;
  end if;
  select * into v_unit from public.store_phone_units where id=v_app.phone_unit_id and store_id=new.store_id
    and product_id=v_app.product_id and variant_id is not distinct from v_app.variant_id for update;
  if not found or v_unit.reserved_application_id is distinct from v_app.id or v_unit.sale_id is not null then
    raise exception 'reserved IMEI is no longer available' using errcode='P0I02';
  end if;
  update public.store_phone_units set reserved_application_id=null,sale_id=new.id where id=v_unit.id;
  return new;
end; $$;
create trigger sales_assign_phone_unit after insert on public.sales
  for each row execute function private.sell_reserved_phone_unit();
revoke all on function private.sell_reserved_phone_unit() from public,anon,authenticated;

create function private.return_cancelled_phone_unit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status='cancelled' and old.status is distinct from 'cancelled' then
    update public.store_phone_units set sale_id=null
      where sale_id=new.id;
  end if;
  return new;
end; $$;
create trigger sales_return_cancelled_phone_unit after update of status on public.sales
  for each row execute function private.return_cancelled_phone_unit();
revoke all on function private.return_cancelled_phone_unit() from public,anon,authenticated;

notify pgrst, 'reload schema';
