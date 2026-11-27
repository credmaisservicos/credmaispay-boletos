-- Session and integration entry points share the same tenant-bound planning and apply operations.
create function private.stage_store_product_import(p_store uuid,p_actor uuid,p_rows jsonb,p_mode text,p_origin text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_job uuid;
begin
  if p_mode is null or p_mode not in ('fill_missing','overwrite') or p_origin is null or p_origin not in ('json','spreadsheet','nfe','api')
    or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid product import input' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) x where jsonb_typeof(x)<>'object' or octet_length(x::text)>65536) then
    raise exception 'invalid product import batch' using errcode='22023';
  end if;
  insert into public.import_jobs(store_id,kind,origin,mode,total_rows,created_by)
  values(p_store,'products',p_origin,p_mode,jsonb_array_length(p_rows),p_actor) returning id into v_job;

  with planned as materialized (
    select x.fields,x.row_number,private.plan_store_product_import(p_store,x.fields,p_mode) as plan,
      nullif(lower(trim(x.fields->>'sku')),'') as sku,nullif(trim(x.fields->>'barcode'),'') as barcode,
      nullif(lower(trim(x.fields->>'name')),'') as name,coalesce(nullif(lower(trim(x.fields->>'brand')),''),'') as brand
    from jsonb_array_elements(p_rows) with ordinality x(fields,row_number)
  ), checked as (
    select p.*,coalesce(p.plan->>'error',case when exists(
      select 1 from planned peer where peer.row_number<>p.row_number and not (peer.plan ? 'error') and (
        peer.plan->>'target_id'=p.plan->>'target_id' or peer.sku=p.sku or peer.barcode=p.barcode
        or (peer.name=p.name and peer.brand=p.brand and ((p.sku is null and p.barcode is null) or (peer.sku is null and peer.barcode is null)))
      )
    ) then 'duplicate_in_batch' end) as issue from planned p
  )
  insert into public.import_rows(job_id,store_id,row_number,fields,normalized_fields,proposed_action,status,error_codes)
  select v_job,p_store,row_number,fields,case when issue is null then plan end,case when issue is null then plan->>'action' end,
    case when issue is null then 'staged' else 'rejected' end,case when issue is null then '{}' else array[issue] end from checked;
  update public.import_jobs set rejected_rows=(select count(*) from public.import_rows where job_id=v_job and status='rejected') where id=v_job;
  return v_job;
end;
$$;

create or replace function private.preview_store_product_import(p_rows jsonb,p_mode text,p_origin text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid());
begin
  if v_actor is null or v_store is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  if p_origin is null or p_origin not in ('spreadsheet','json','nfe') then raise exception 'invalid origin' using errcode='22023'; end if;
  return private.stage_store_product_import(v_store,v_actor,p_rows,p_mode,p_origin);
end;
$$;

create function private.apply_store_product_import_for_unit(p_store uuid,p_actor uuid,p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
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
  insert into public.store_products(store_id,created_by,niche,installment_count,name,brand,sku,barcode,description,price_cents,cost_cents)
  select p_store,p_actor,v_niche,least(6,private.store_max_installments(p_store)),p.name,p.brand,p.sku,p.barcode,p.description,p.price_cents,p.cost_cents
  from public.import_rows r cross join lateral jsonb_to_record(r.normalized_fields->'next')
    p(name text,brand text,sku text,barcode text,description text,price_cents bigint,cost_cents bigint)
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

create or replace function private.apply_store_product_import(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid());
begin
  if v_actor is null or v_store is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  return private.apply_store_product_import_for_unit(v_store,v_actor,p_job_id);
end;
$$;

create table private.store_api_idempotency (
  store_id uuid not null references public.stores(id),
  key_id uuid not null references private.api_keys(id) on delete cascade,
  operation text not null check (operation='products.import'),
  request_hash bytea not null check(octet_length(request_hash)=32),
  body_hash bytea not null check(octet_length(body_hash)=32),
  expires_at timestamptz not null,
  reply jsonb,
  primary key(store_id,key_id,operation,request_hash)
);
create index store_api_idempotency_expiry_idx on private.store_api_idempotency(expires_at);
alter table private.store_api_idempotency enable row level security;
revoke all on private.store_api_idempotency from public,anon,authenticated,service_role;

create function public.import_store_api_products(p_key_id uuid,p_idempotency_key text,p_rows jsonb,p_mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_store uuid;
  v_actor uuid;
  v_job uuid;
  v_body bytea;
  v_request bytea;
  v_saved private.store_api_idempotency;
  v_reply jsonb;
  v_now timestamptz:=statement_timestamp();
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select created_by into v_actor from private.api_keys where id=p_key_id and revoked_at is null for update;
  if not found or v_actor is null then raise exception 'issuer unavailable' using errcode='42501'; end if;
  v_store:=private.store_api_read_unit(p_key_id,'produtos:gravar');
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{1,128}$'
    or p_mode is null or p_mode not in ('fill_missing','overwrite') or jsonb_typeof(p_rows) is distinct from 'array'
    or octet_length(p_rows::text)>262144 then raise exception 'invalid import request' using errcode='22023'; end if;
  v_body:=extensions.digest(jsonb_build_array(p_mode,p_rows)::text,'sha256');
  v_request:=extensions.digest(p_idempotency_key,'sha256');

  insert into private.store_api_idempotency(store_id,key_id,operation,request_hash,body_hash,expires_at)
  values(v_store,p_key_id,'products.import',v_request,v_body,v_now+interval '24 hours')
  on conflict(store_id,key_id,operation,request_hash) do nothing;
  select * into v_saved from private.store_api_idempotency
    where store_id=v_store and key_id=p_key_id and operation='products.import' and request_hash=v_request for update;
  if v_saved.expires_at>v_now and v_saved.reply is not null then
    if v_saved.body_hash<>v_body then return '{"status":"conflict"}'::jsonb; end if;
    return jsonb_build_object('status','completed','replayed',true,'result',v_saved.reply);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('product-import:'||v_store::text,0));
  v_job:=private.stage_store_product_import(v_store,v_actor,p_rows,p_mode,'api');
  v_reply:=private.apply_store_product_import_for_unit(v_store,v_actor,v_job);
  v_reply:=v_reply||jsonb_build_object('import_id',v_job,'errors',coalesce((
    select jsonb_agg(jsonb_build_object('row',r.row_number,'codes',r.error_codes) order by r.row_number)
    from public.import_rows r where r.job_id=v_job and r.store_id=v_store and r.status='rejected'
  ),'[]'::jsonb));
  update private.store_api_idempotency set body_hash=v_body,expires_at=v_now+interval '24 hours',reply=v_reply
    where store_id=v_store and key_id=p_key_id and operation='products.import' and request_hash=v_request;
  return jsonb_build_object('status','completed','replayed',false,'result',v_reply);
end;
$$;

create or replace function public.purge_store_api_request_buckets()
returns integer language plpgsql security definer set search_path='' as $$
declare v_removed integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  with expired as (
    select b.kind,b.subject,b.bucket_started from private.api_request_buckets b
    where (b.kind in ('key','origin') and b.bucket_started<now()-interval '48 hours')
      or (b.kind='unit' and b.bucket_started<now()-interval '62 days')
    order by b.bucket_started limit 5000 for update skip locked
  )
  delete from private.api_request_buckets b using expired e
    where (b.kind,b.subject,b.bucket_started)=(e.kind,e.subject,e.bucket_started);
  get diagnostics v_removed=row_count;

  with stale as (
    select store_id,key_id,operation,request_hash from private.store_api_idempotency
    where expires_at<=now() order by expires_at limit 5000 for update skip locked
  )
  delete from private.store_api_idempotency i using stale e
    where (i.store_id,i.key_id,i.operation,i.request_hash)=(e.store_id,e.key_id,e.operation,e.request_hash);
  return v_removed;
end;
$$;

revoke all on function private.stage_store_product_import(uuid,uuid,jsonb,text,text),private.apply_store_product_import_for_unit(uuid,uuid,uuid),
  public.import_store_api_products(uuid,text,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.import_store_api_products(uuid,text,jsonb,text) to service_role;
notify pgrst,'reload schema';
