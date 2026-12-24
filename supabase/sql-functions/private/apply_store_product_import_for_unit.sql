CREATE OR REPLACE FUNCTION private.apply_store_product_import_for_unit(p_store uuid, p_actor uuid, p_job_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_job public.import_jobs;
  v_created integer; v_updated integer; v_skipped integer; v_rows integer; v_niche text; v_result jsonb;
begin
  select * into v_job from public.import_jobs where id=p_job_id and store_id=p_store and kind='products' for update;
  if not found then raise exception 'product import not found' using errcode='42501'; end if;
  if v_job.status='completed' then
    return jsonb_build_object('created',v_job.created_rows,'updated',v_job.updated_rows,'skipped',v_job.skipped_rows,'rejected',v_job.rejected_rows);
  end if;
  if v_job.status<>'staged' then raise exception 'invalid product import status' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('product-import:'||p_store::text,0));
  perform 1 from public.import_rows r where r.job_id=v_job.id and r.store_id=p_store
    and r.created_at>statement_timestamp()-interval '720 hours' order by r.row_number for update;
  get diagnostics v_rows=row_count;
  if v_rows<>v_job.total_rows then raise exception 'product import preview expired' using errcode='P0D05'; end if;
  perform 1 from public.store_products p where p.store_id=p_store and p.id in (
    select (r.normalized_fields->>'target_id')::uuid from public.import_rows r where r.job_id=v_job.id and r.status='staged'
  ) order by p.id for update;
  if exists(select 1 from public.import_rows r where r.job_id=v_job.id and r.status='staged'
      and private.plan_store_product_import(p_store,r.fields,v_job.mode) is distinct from r.normalized_fields) then
    raise exception 'catalog changed after product import preview' using errcode='P0D05';
  end if;

  select case when segment='otica' then segment end into v_niche from public.stores where id=p_store;
  insert into public.store_products(store_id,created_by,niche,installment_count,name,brand,sku,barcode,description,price_cents,cost_cents,kind,track_stock)
  select p_store,p_actor,v_niche,least(6,private.store_max_installments(p_store)),p.name,p.brand,p.sku,p.barcode,p.description,p.price_cents,p.cost_cents,
    coalesce(p.kind,'product'),coalesce(p.kind,'product')='product'
  from public.import_rows r cross join lateral jsonb_to_record(r.normalized_fields->'next')
    p(name text,brand text,sku text,barcode text,description text,price_cents bigint,cost_cents bigint,kind text)
  where r.job_id=v_job.id and r.status='staged' and r.proposed_action='create'
  on conflict(store_id,lower(sku)) where sku is not null do nothing;
  get diagnostics v_created=row_count;
  update public.store_products p set name=x.name,brand=x.brand,sku=x.sku,barcode=x.barcode,description=x.description,
    price_cents=x.price_cents,cost_cents=x.cost_cents,updated_at=now()
  from public.import_rows r cross join lateral jsonb_to_record(r.normalized_fields->'next')
    x(name text,brand text,sku text,barcode text,description text,price_cents bigint,cost_cents bigint)
  where r.job_id=v_job.id and r.status='staged' and r.proposed_action='update' and p.store_id=p_store and p.id=(r.normalized_fields->>'target_id')::uuid;
  get diagnostics v_updated=row_count;
  select count(*) into v_skipped from public.import_rows where job_id=v_job.id and status='staged' and proposed_action='skip';
  if v_created+v_updated+v_skipped+v_job.rejected_rows<>v_job.total_rows then
    raise exception 'catalog changed during product import' using errcode='P0D05';
  end if;
  update public.import_rows set status=case when proposed_action='skip' then 'skipped' else 'applied' end where job_id=v_job.id and status='staged';
  update public.import_jobs set status='completed',created_rows=v_created,updated_rows=v_updated,skipped_rows=v_skipped where id=v_job.id;
  v_result:=jsonb_build_object('created',v_created,'updated',v_updated,'skipped',v_skipped,'rejected',v_job.rejected_rows);
  insert into public.audit_events(store_id,actor_id,event_type,details) values(p_store,p_actor,'import.products_applied',
    v_result||jsonb_build_object('job_id',v_job.id,'mode',v_job.mode,'origin',v_job.origin));
  return v_result;
end;
$$;
