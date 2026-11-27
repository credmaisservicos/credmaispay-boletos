alter table public.store_products
  add column network_source_product_id uuid references public.store_products(id) on delete set null,
  add column network_price_editable boolean not null default false;
create unique index store_products_network_copy_idx on public.store_products(store_id,network_source_product_id)
  where network_source_product_id is not null;
create index store_products_network_source_idx on public.store_products(network_source_product_id)
  where network_source_product_id is not null;

alter table public.product_variants add column network_source_variant_id uuid references public.product_variants(id) on delete set null;
create index product_variants_network_source_idx on public.product_variants(network_source_variant_id)
  where network_source_variant_id is not null;

create function private.can_change_network_product_price(p_product public.store_products)
returns boolean language sql stable set search_path='' as $$
  select p_product.network_source_product_id is null or p_product.network_price_editable or exists (
    select 1 from public.store_products source
    where source.id=p_product.network_source_product_id and source.store_id=(select private.network_root_id())
      and source.store_id=(select private.current_store_id())
  );
$$;

create function private.guard_network_product_prices()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_product public.store_products;
begin
  if tg_table_name='store_products' then
    v_product:=old;
  else
    if tg_op='INSERT' then
      if new.price_cents is null then return new; end if;
    elsif new.price_cents is not distinct from old.price_cents then return new;
    end if;
    select * into v_product from public.store_products where id=new.product_id and store_id=new.store_id for share;
  end if;
  if not private.can_change_network_product_price(v_product) then
    raise exception 'network product price locked' using errcode='P0D04';
  end if;
  return new;
end;
$$;

create trigger guard_network_product_prices before update of price_cents,entry_cents on public.store_products
  for each row when ((old.price_cents,old.entry_cents) is distinct from (new.price_cents,new.entry_cents))
  execute function private.guard_network_product_prices();
create trigger guard_network_variant_prices before insert or update of price_cents on public.product_variants
  for each row execute function private.guard_network_product_prices();

create function public.publish_store_network_catalog(p_branch_id uuid,p_product_ids uuid[],p_price_editable boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_matrix uuid:=(select private.current_store_id());
  v_matrix_segment text;
  v_branch public.stores;
  v_id uuid;
  v_source public.store_products;
  v_copy uuid;
  v_previous_editable boolean;
  v_created integer:=0;
  v_updated integer:=0;
begin
  if v_matrix is null or v_matrix is distinct from (select private.network_root_id()) then
    raise exception 'matrix catalog administrator required' using errcode='42501';
  end if;
  select segment into v_matrix_segment from public.stores where id=v_matrix and active for share;
  if not found or v_matrix is distinct from (select private.network_root_id()) then
    raise exception 'matrix catalog administrator required' using errcode='42501';
  end if;
  select * into v_branch from public.stores where id=p_branch_id and active and parent_store_id=v_matrix for share;
  if not found then raise exception 'catalog branch outside matrix' using errcode='42501'; end if;
  if p_product_ids is null or array_ndims(p_product_ids) is distinct from 1 or cardinality(p_product_ids) not between 1 and 50
    or exists(select 1 from unnest(p_product_ids) as item(id) where item.id is null)
    or p_price_editable is null then raise exception 'invalid catalog selection' using errcode='22023'; end if;

  for v_id in select distinct item.id from unnest(p_product_ids) as item(id) order by item.id loop
    select * into v_source from public.store_products where id=v_id and store_id=v_matrix and active and network_source_product_id is null for share;
    if not found then raise exception 'product outside active matrix catalog' using errcode='42501'; end if;
    if v_branch.segment='otica' and coalesce(v_source.niche,v_matrix_segment) is distinct from 'otica' then
      raise exception 'product niche incompatible with branch' using errcode='22023';
    end if;

    -- A repeated submission locks or updates its existing branch copy. It preserves branch stock and local identifiers.
    perform pg_advisory_xact_lock(hashtextextended('network-catalog:'||p_branch_id::text||':'||v_id::text,0));
    select id,network_price_editable into v_copy,v_previous_editable from public.store_products
    where store_id=p_branch_id and network_source_product_id=v_id for update;
    if not found then
      if v_source.installment_count>private.store_max_installments(p_branch_id) then
        raise exception 'product terms exceed branch limit' using errcode='22023';
      end if;
      insert into public.store_products(store_id,name,price_cents,entry_cents,installment_count,payment_frequency,created_by,
        kind,niche,category,brand,sku,barcode,description,unit,attributes,track_stock,network_source_product_id,network_price_editable)
      values(p_branch_id,v_source.name,v_source.price_cents,v_source.entry_cents,v_source.installment_count,v_source.payment_frequency,(select auth.uid()),
        v_source.kind,case when v_branch.segment='otica' then 'otica' else v_source.niche end,
        v_source.category,v_source.brand,v_source.sku,v_source.barcode,v_source.description,v_source.unit,
        v_source.attributes,v_source.track_stock,v_id,p_price_editable)
      returning id into v_copy;
      insert into public.product_variants(store_id,product_id,attributes,sku,price_cents,network_source_variant_id)
      select p_branch_id,v_copy,attributes,sku,price_cents,id from public.product_variants where product_id=v_id and store_id=v_matrix and active;
      v_created:=v_created+1;
      continue;
    end if;

    if p_price_editable then
      update public.store_products set network_price_editable=true,updated_at=now() where id=v_copy and not v_previous_editable;
    else
      update public.store_products set network_price_editable=false,price_cents=v_source.price_cents,entry_cents=v_source.entry_cents,
        updated_at=now() where id=v_copy;
      update public.product_variants dest set price_cents=(
        select source.price_cents from public.product_variants source where source.id=dest.network_source_variant_id and source.product_id=v_id
      ) where dest.product_id=v_copy;
    end if;
    v_updated:=v_updated+1;
  end loop;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_matrix,(select auth.uid()),'product.network_published',jsonb_build_object('branch_id',p_branch_id,'product_ids',p_product_ids,
    'price_editable',p_price_editable,'created',v_created,'updated',v_updated));
  return jsonb_build_object('created',v_created,'updated',v_updated);
end;
$$;

revoke all on function private.can_change_network_product_price(public.store_products),private.guard_network_product_prices(),
  public.publish_store_network_catalog(uuid,uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.publish_store_network_catalog(uuid,uuid[],boolean) to authenticated;
