create function public.adjust_store_product_prices(p_adjustment_bps integer,p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id()); v_item record; v_next numeric;
  v_seen integer:=0; v_changes jsonb:='[]'::jsonb;
begin
  if v_store is null or not (select private.store_can('produtos_ler') and private.store_can('produtos_editar')) then
    raise exception 'catalog price adjustment denied' using errcode='42501';
  end if;
  if p_adjustment_bps is null or p_adjustment_bps=0 or p_adjustment_bps<=-10000
    or jsonb_typeof(p_items) is distinct from 'array' then raise exception 'invalid bulk price adjustment' using errcode='22023'; end if;
  if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'invalid bulk price selection' using errcode='22023'; end if;
  if (select count(distinct id) from jsonb_to_recordset(p_items) item(id uuid,expected_cents bigint))<>jsonb_array_length(p_items)
    or exists(select 1 from jsonb_to_recordset(p_items) item(id uuid,expected_cents bigint)
      where expected_cents is null or expected_cents not between 1 and 99999999999) then
    raise exception 'invalid bulk price selection' using errcode='22023';
  end if;

  for v_item in
    select p.id,p.price_cents,p.entry_cents,p.network_source_product_id,p.network_price_editable,item.expected_cents
    from jsonb_to_recordset(p_items) item(id uuid,expected_cents bigint)
    join public.store_products p on p.id=item.id and p.store_id=v_store
    order by p.id for update of p
  loop
    v_seen:=v_seen+1;
    if v_item.network_source_product_id is not null and not v_item.network_price_editable then
      raise exception 'network product price locked' using errcode='P0D04';
    end if;
    if v_item.price_cents<>v_item.expected_cents then
      raise exception 'catalog price changed since preview' using errcode='P0D05';
    end if;
    v_next:=round(v_item.price_cents::numeric*(10000::numeric+p_adjustment_bps)/10000);
    if v_next<=v_item.entry_cents or v_next>99999999999 then
      raise exception 'bulk price outside product limits' using errcode='22023';
    end if;
    if v_next<>v_item.price_cents then
      update public.store_products set price_cents=v_next::bigint,updated_at=now() where id=v_item.id and store_id=v_store;
      v_changes:=v_changes||jsonb_build_object('product_id',v_item.id,'before_cents',v_item.price_cents,'after_cents',v_next::bigint);
    end if;
  end loop;
  if v_seen<>jsonb_array_length(p_items) then raise exception 'catalog item outside unit' using errcode='42501'; end if;

  if jsonb_array_length(v_changes)>0 then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,(select auth.uid()),'product.bulk_prices_adjusted',jsonb_build_object('adjustment_bps',p_adjustment_bps,'changes',v_changes));
  end if;
  return jsonb_build_object('updated',jsonb_array_length(v_changes));
end;
$$;

revoke all on function public.adjust_store_product_prices(integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.adjust_store_product_prices(integer,jsonb) to authenticated;
