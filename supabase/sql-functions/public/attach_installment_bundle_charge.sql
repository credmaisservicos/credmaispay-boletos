CREATE OR REPLACE FUNCTION public.attach_installment_bundle_charge(p_sale_id uuid, p_numbers integer[], p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone, p_amount_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale public.sales; v_quote jsonb; v_numbers integer[]; v_ids uuid[];
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' then raise exception 'sale is not payable' using errcode='22023'; end if;
  if exists(select 1 from public.installment_bundles where sale_id=v_sale.id and charge_id=p_charge_id) then return; end if;
  if p_charge_id is null or length(p_charge_id)>120 or p_copy_paste is null or length(p_copy_paste)>1000
    or p_expires_at is null or p_expires_at<=now() or p_expires_at>now()+interval '4 days' then
    raise exception 'invalid charge details' using errcode='22023';
  end if;
  v_quote:=private.bundle_quote(v_sale.id,p_numbers);
  if v_quote is null then raise exception 'nothing to pay' using errcode='22023'; end if;
  select array_agg(value::integer order by ordinality) into v_numbers
  from jsonb_array_elements_text(v_quote->'numbers') with ordinality as numbers(value,ordinality);
  select array_agg((item->>'installment_id')::uuid order by (item->>'installment_number')::integer) into v_ids
  from jsonb_array_elements(v_quote->'items') as items(item);
  if p_amount_cents is distinct from (v_quote->>'amount_cents')::bigint then raise exception 'bundle amount changed' using errcode='22023'; end if;
  if not exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id and c.kind='bundle'
    and c.bundle_numbers=v_numbers and c.expires_at>now()) then raise exception 'bundle reservation expired' using errcode='22023'; end if;
  perform 1 from public.installments i where i.sale_id=v_sale.id and i.id=any(v_ids) order by i.installment_number for update;
  if exists(select 1 from public.installments i where i.sale_id=v_sale.id and i.id=any(v_ids)
    and private.installment_blocks_consolidated_payment(i,false)) then
    raise exception 'installment payment is active' using errcode='22023';
  end if;
  update public.installment_bundles set status='replaced' where sale_id=v_sale.id and status='open'
    and (charge_expires_at<=now() or installment_ids=v_ids);
  insert into public.installment_bundles(store_id,sale_id,amount_cents,installment_ids,items,charge_id,pix_copy_paste,charge_expires_at)
  values(v_sale.store_id,v_sale.id,p_amount_cents,v_ids,v_quote->'items',p_charge_id,p_copy_paste,p_expires_at);
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,null,'bundle.pix_created',
    jsonb_build_object('sale_id',v_sale.id,'amount_cents',p_amount_cents,'installments',cardinality(v_ids),'expires_at',p_expires_at));
end;
$$;
