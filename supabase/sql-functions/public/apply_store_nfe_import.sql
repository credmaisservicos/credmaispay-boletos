CREATE OR REPLACE FUNCTION public.apply_store_nfe_import(p_job_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job public.import_jobs;
  v_result jsonb; v_row public.import_rows; v_products uuid[]; v_product uuid; v_affected integer;
  v_stock integer:=0; v_classified integer:=0;
begin
  if v_store is null or v_actor is null or not (select private.store_can('produtos_importar')) or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'NF-e import access required' using errcode='42501'; end if;
  select * into v_job from public.import_jobs where id=p_job_id and store_id=v_store and kind='products' and origin='nfe' and created_by=v_actor for update;
  if not found then raise exception 'NF-e import unavailable' using errcode='42501'; end if;
  if v_job.status='completed' then
    return jsonb_build_object('created',v_job.created_rows,'updated',v_job.updated_rows,'skipped',v_job.skipped_rows,
      'rejected',v_job.rejected_rows,'stock_entries',v_job.nfe_stock_entries,'classified',v_job.nfe_classified_rows);
  end if;
  if v_job.status<>'staged' then raise exception 'invalid NF-e import status' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('product-import:'||v_store::text,0));
  perform 1 from public.store_products p where p.store_id=v_store and p.id in (
    select (r.normalized_fields->>'target_id')::uuid from public.import_rows r where r.job_id=v_job.id and r.status='staged'
  ) order by p.id for update;
  if exists(select 1 from public.import_rows r where r.job_id=v_job.id and r.status='staged' and (r.nfe_data->>'stock_requested')::boolean)
    and not (select private.store_can('estoque_movimentar')) then raise exception 'stock access required' using errcode='42501'; end if;
  if exists(select 1 from public.import_rows r where r.job_id=v_job.id and r.status='staged' and (
      private.check_nfe_catalog_assignment(v_store,(r.normalized_fields->>'target_id')::uuid,r.nfe_data) is not null
      or (r.nfe_data->>'stock_pending')::boolean and exists(select 1 from private.nfe_catalog_receipts n where n.store_id=v_store
        and n.key_hash=r.nfe_data->>'key_hash' and n.item=(r.nfe_data->>'item')::integer and n.received_at is not null)
    )) then raise exception 'NF-e assignment changed since preview' using errcode='P0D05'; end if;

  v_result:=private.apply_store_product_import(v_job.id);
  for v_row in select * from public.import_rows r where r.job_id=v_job.id and r.store_id=v_store and r.status in('applied','skipped') order by r.row_number loop
    v_product:=(v_row.normalized_fields->>'target_id')::uuid;
    if v_product is null then
      select array(select p.id from public.store_products p where p.store_id=v_store and p.kind='product' and p.active and (
        v_row.fields->>'barcode' is not null and p.barcode=v_row.fields->>'barcode'
        or v_row.fields->>'barcode' is null and lower(trim(p.name))=lower(v_row.fields->>'name') and nullif(trim(p.brand),'') is null
      ) limit 2) into v_products;
      if cardinality(v_products)<>1 then raise exception 'NF-e product identity changed' using errcode='P0D05'; end if;
      v_product:=v_products[1];
      update public.store_products set unit=v_row.nfe_data->>'unit' where id=v_product and store_id=v_store;
    end if;
    update public.store_products set ncm=v_row.nfe_data->>'ncm',updated_at=now() where id=v_product and store_id=v_store and ncm is null;
    get diagnostics v_affected=row_count;
    v_classified:=v_classified+v_affected;
    insert into private.nfe_catalog_receipts(store_id,key_hash,item,product_id)
    values(v_store,v_row.nfe_data->>'key_hash',(v_row.nfe_data->>'item')::integer,v_product) on conflict do nothing;
    if (v_row.nfe_data->>'stock_pending')::boolean then
      update private.nfe_catalog_receipts set received_at=now() where store_id=v_store and key_hash=v_row.nfe_data->>'key_hash'
        and item=(v_row.nfe_data->>'item')::integer and product_id=v_product and received_at is null;
      if not found then raise exception 'NF-e receipt was already processed' using errcode='P0D05'; end if;
      perform public.adjust_stock(v_product,null,(v_row.nfe_data->>'quantity')::numeric::integer,'entrada','Entrada de compra por NF-e');
      v_stock:=v_stock+1;
    end if;
  end loop;
  update public.import_jobs set nfe_stock_entries=v_stock,nfe_classified_rows=v_classified where id=v_job.id;
  insert into public.audit_events(store_id,actor_id,event_type,details) values(v_store,v_actor,'import.nfe_applied',
    jsonb_build_object('job_id',v_job.id,'margin_bps',v_job.nfe_margin_bps,'stock_entries',v_stock,'classified',v_classified));
  return v_result||jsonb_build_object('stock_entries',v_stock,'classified',v_classified);
end;
$$;
