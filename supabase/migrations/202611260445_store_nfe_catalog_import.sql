alter table public.store_products add column ncm text check(ncm ~ '^[0-9]{8}$');
alter table public.import_rows add column nfe_data jsonb check(jsonb_typeof(nfe_data)='object' and octet_length(nfe_data::text)<=4096);
alter table public.import_jobs
  add column nfe_margin_bps smallint check(nfe_margin_bps between 0 and 9999),
  add column nfe_stock_entries integer not null default 0 check(nfe_stock_entries>=0 and nfe_stock_entries<=total_rows),
  add column nfe_classified_rows integer not null default 0 check(nfe_classified_rows>=0 and nfe_classified_rows<=total_rows);

-- The reference is a digest of the access key, not the XML or the issuer's document.
create table private.nfe_catalog_receipts (
  store_id uuid not null references public.stores(id),
  key_hash text not null check(key_hash ~ '^[0-9a-f]{64}$'),
  item integer not null check(item between 1 and 990),
  product_id uuid,
  received_at timestamptz,
  primary key(store_id,key_hash,item),
  foreign key(product_id,store_id) references public.store_products(id,store_id) on delete set null(product_id)
);
create index nfe_catalog_receipts_product_idx on private.nfe_catalog_receipts(product_id,store_id) where product_id is not null;
alter table private.nfe_catalog_receipts enable row level security;
revoke all on private.nfe_catalog_receipts from public,anon,authenticated,service_role;

alter function public.apply_store_product_import(uuid) set schema private;
revoke all on function private.apply_store_product_import(uuid) from public,anon,authenticated,service_role;

create function public.apply_store_product_import(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if (select auth.uid()) is null or (select private.current_store_id()) is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  if not exists(select 1 from public.import_jobs j where j.id=p_job_id and j.store_id=(select private.current_store_id())
      and j.kind='products' and j.origin<>'nfe') then raise exception 'product import not found' using errcode='42501'; end if;
  return private.apply_store_product_import(p_job_id);
end;
$$;

revoke all on function public.apply_store_product_import(uuid) from public,anon,authenticated,service_role;
grant execute on function public.apply_store_product_import(uuid) to authenticated;

create or replace function public.preview_store_product_import(p_rows jsonb,p_mode text,p_origin text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_rows jsonb; v_job uuid;
begin
  if (select auth.uid()) is null or (select private.current_store_id()) is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  if p_origin is null or p_origin not in('spreadsheet','json') then raise exception 'invalid product import origin' using errcode='22023'; end if;
  if p_origin is distinct from 'spreadsheet' or jsonb_typeof(p_rows) is distinct from 'array' then
    return private.preview_store_product_import(p_rows,p_mode,p_origin);
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) f where jsonb_typeof(f)<>'object'
      or (f ? 'line' and (jsonb_typeof(f->'line') is distinct from 'number' or (f->>'line') !~ '^[1-9][0-9]{0,6}$'))) then
    raise exception 'invalid product spreadsheet positions' using errcode='22023';
  end if;
  select jsonb_agg(x.fields-'line' order by x.row_number) into v_rows
  from jsonb_array_elements(p_rows) with ordinality x(fields,row_number);
  v_job:=private.preview_store_product_import(v_rows,p_mode,p_origin);
  update public.import_rows r set source_line=(x.fields->>'line')::integer
  from jsonb_array_elements(p_rows) with ordinality x(fields,row_number)
  where r.job_id=v_job and r.store_id=(select private.current_store_id()) and r.row_number=x.row_number and x.fields ? 'line';
  return v_job;
end;
$$;

create or replace function private.preview_store_product_import(p_rows jsonb,p_mode text,p_origin text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job uuid;
begin
  if v_actor is null or v_store is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  if p_origin is null or p_origin not in('spreadsheet','json','nfe') or p_mode is null or p_mode not in ('fill_missing','overwrite') or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid product import input' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) x where jsonb_typeof(x)<>'object' or octet_length(x::text)>65536) then
    raise exception 'invalid product import batch' using errcode='22023';
  end if;
  insert into public.import_jobs(store_id,kind,origin,mode,total_rows,created_by)
  values(v_store,'products',p_origin,p_mode,jsonb_array_length(p_rows),v_actor) returning id into v_job;

  with planned as materialized (
    select x.fields,x.row_number,private.plan_store_product_import(v_store,x.fields,p_mode) as plan,
      nullif(lower(trim(x.fields->>'sku')),'') as sku,nullif(trim(x.fields->>'barcode'),'') as barcode,
      nullif(lower(trim(x.fields->>'name')),'') as name,coalesce(nullif(lower(trim(x.fields->>'brand')),''),'') as brand
    from jsonb_array_elements(p_rows) with ordinality x(fields,row_number)
  ), checked as (
    select p.*,coalesce(p.plan->>'error',case when exists(
      select 1 from planned peer where peer.row_number<>p.row_number and not (peer.plan ? 'error') and (
        peer.plan->>'target_id'=p.plan->>'target_id' or peer.sku=p.sku or peer.barcode=p.barcode
        or (peer.name=p.name and peer.brand=p.brand and ((p.sku is null and p.barcode is null) or (peer.sku is null and peer.barcode is null)))
      )
    ) then 'duplicate_in_batch' end) as issue
    from planned p
  )
  insert into public.import_rows(job_id,store_id,row_number,fields,normalized_fields,proposed_action,status,error_codes)
  select v_job,v_store,row_number,fields,case when issue is null then plan end,case when issue is null then plan->>'action' end,
    case when issue is null then 'staged' else 'rejected' end,case when issue is null then '{}' else array[issue] end
  from checked;
  update public.import_jobs set rejected_rows=(select count(*) from public.import_rows where job_id=v_job and status='rejected') where id=v_job;
  return v_job;
end;
$$;

create function private.nfe_catalog_item(p_fields jsonb,p_margin_bps integer,p_stock boolean)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  v_unit text; v_qty numeric; v_cost numeric; v_price numeric; v_barcode text:=nullif(trim(p_fields->>'barcode'),'');
  v_unit_label text:=upper(trim(p_fields->>'unit'));
begin
  if p_fields-array['name','supplier_code','barcode','ncm','unit','quantity','unit_cost','key_hash','item']<>'{}'::jsonb
    or exists(select 1 from jsonb_each(p_fields) f where jsonb_typeof(f.value)<>'null' and jsonb_typeof(f.value)<>
      case when f.key='item' then 'number' else 'string' end)
    or coalesce(p_fields->>'key_hash','') !~ '^[0-9a-f]{64}$' or coalesce(p_fields->>'item','') !~ '^[1-9][0-9]{0,2}$'
    or length(trim(coalesce(p_fields->>'name',''))) not between 2 and 120 or length(trim(p_fields->>'supplier_code'))>60
    or coalesce(p_fields->>'ncm','') !~ '^[0-9]{8}$'
    or coalesce(p_fields->>'quantity','') !~ '^[0-9]{1,11}(\.[0-9]{1,4})?$'
    or coalesce(p_fields->>'unit_cost','') !~ '^[0-9]{1,11}(\.[0-9]{1,10})?$'
    or v_barcode !~ '^[0-9]{8}([0-9]{4,6})?$' then return '{"error":"invalid_nfe_item"}'; end if;
  if (p_fields->>'item')::integer>990 then return '{"error":"invalid_nfe_item"}'; end if;
  v_unit:=case
    when v_unit_label in('UN','UND','UNID','PC','PÇ') then 'un'
    when v_unit_label in('PAR','PR') then 'par'
    when v_unit_label in('CX','CAIXA') then 'caixa'
    when v_unit_label in('KIT','KG','M','M2','SACO','LATA','LITRO') then lower(v_unit_label)
    when v_unit_label in('L','LT') then 'litro'
  end;
  if v_unit is null then return '{"error":"nfe_unsupported_unit"}'; end if;
  v_qty:=(p_fields->>'quantity')::numeric;
  if v_qty<=0 then return '{"error":"invalid_nfe_item"}'; end if;
  if p_stock and (v_qty<>trunc(v_qty) or v_qty>100000) then return '{"error":"nfe_stock_quantity"}'; end if;
  v_cost:=round((p_fields->>'unit_cost')::numeric*100);
  v_price:=ceil(v_cost*10000/(10000-p_margin_bps));
  if v_price not between 1 and 99999999999 then return '{"error":"nfe_price_unavailable"}'; end if;
  return jsonb_build_object('catalog',jsonb_build_object('name',trim(p_fields->>'name'),'barcode',v_barcode,'price_cents',v_price,'cost_cents',v_cost),
    'meta',jsonb_build_object('key_hash',p_fields->>'key_hash','item',(p_fields->>'item')::integer,'ncm',p_fields->>'ncm','unit',v_unit,
      'source_unit',v_unit_label,'quantity',v_qty,'supplier_code',nullif(trim(p_fields->>'supplier_code'),''),'stock_requested',p_stock,'margin_bps',p_margin_bps));
end;
$$;

create function private.check_nfe_catalog_assignment(p_store uuid,p_target uuid,p_meta jsonb)
returns text language plpgsql stable set search_path='' as $$
declare v_product public.store_products; v_receipt private.nfe_catalog_receipts;
begin
  select * into v_receipt from private.nfe_catalog_receipts r where r.store_id=p_store and r.key_hash=p_meta->>'key_hash'
    and r.item=(p_meta->>'item')::integer;
  if found and (v_receipt.product_id is null or v_receipt.product_id is distinct from p_target) then return 'nfe_receipt_product_changed'; end if;
  if p_target is null then return null; end if;
  select * into v_product from public.store_products p where p.id=p_target and p.store_id=p_store;
  if not found then return 'nfe_receipt_product_changed'; end if;
  if v_product.unit<>p_meta->>'unit' then return 'nfe_catalog_unit_mismatch'; end if;
  if v_product.ncm is not null and v_product.ncm<>p_meta->>'ncm' then return 'nfe_catalog_ncm_mismatch'; end if;
  if (p_meta->>'stock_requested')::boolean and v_receipt.received_at is null and (
    not v_product.track_stock or v_product.stock_qty+(p_meta->>'quantity')::numeric>1000000
    or exists(select 1 from public.product_variants v where v.product_id=p_target and v.store_id=p_store and v.active)
  ) then return 'nfe_stock_unavailable'; end if;
  return null;
end;
$$;

create function public.preview_store_nfe_import(p_rows jsonb,p_margin_bps integer,p_stock boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_job uuid; v_plans jsonb; v_catalog jsonb; v_row record; v_issue text; v_meta jsonb;
begin
  if v_store is null or (select auth.uid()) is null or not (select private.store_can('produtos_importar')) or coalesce(public.store_billing_block(v_store),true)
    or (p_stock and not (select private.store_can('estoque_movimentar'))) then raise exception 'NF-e import access required' using errcode='42501'; end if;
  if p_margin_bps is null or p_margin_bps not between 0 and 9999 or p_stock is null or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid NF-e import batch' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) f where jsonb_typeof(f)<>'object') then raise exception 'invalid NF-e items' using errcode='22023'; end if;
  with items as materialized (
    select x.pos,private.nfe_catalog_item(x.fields,p_margin_bps,p_stock) as data
    from jsonb_array_elements(p_rows) with ordinality x(fields,pos)
  )
  select jsonb_agg(data order by pos),jsonb_agg(coalesce(data->'catalog','{}') order by pos) into v_plans,v_catalog from items;
  v_job:=private.preview_store_product_import(v_catalog,'fill_missing','nfe');

  for v_row in select r.row_number,r.normalized_fields,r.error_codes,x.item
    from jsonb_array_elements(v_plans) with ordinality x(item,pos)
    join public.import_rows r on r.job_id=v_job and r.store_id=v_store and r.row_number=x.pos order by r.row_number
  loop
    v_meta:=v_row.item->'meta';
    v_issue:=coalesce(v_row.item->>'error',v_row.error_codes[1]);
    if v_meta is not null then
      if (select count(*) from jsonb_array_elements(v_plans) x where x#>>'{meta,key_hash}'=v_meta->>'key_hash'
          and x#>>'{meta,item}'=v_meta->>'item')>1 then v_issue:='nfe_duplicate_item'; end if;
      if v_issue is null then v_issue:=private.check_nfe_catalog_assignment(v_store,(v_row.normalized_fields->>'target_id')::uuid,v_meta); end if;
      v_meta:=v_meta||jsonb_build_object('stock_pending',p_stock and not exists(select 1 from private.nfe_catalog_receipts r
        where r.store_id=v_store and r.key_hash=v_meta->>'key_hash' and r.item=(v_meta->>'item')::integer and r.received_at is not null));
    end if;
    update public.import_rows r set nfe_data=v_meta, status=case when v_issue is null then 'staged' else 'rejected' end,
      proposed_action=case when v_issue is null then r.proposed_action end, normalized_fields=case when v_issue is null then r.normalized_fields end,
      error_codes=case when v_issue is null then '{}'::text[] else array[v_issue] end
    where r.job_id=v_job and r.store_id=v_store and r.row_number=v_row.row_number;
  end loop;
  update public.import_jobs set rejected_rows=(select count(*) from public.import_rows where job_id=v_job and status='rejected'),
    nfe_margin_bps=p_margin_bps where id=v_job;
  return v_job;
end;
$$;

create function public.apply_store_nfe_import(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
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

revoke all on function private.nfe_catalog_item(jsonb,integer,boolean),private.check_nfe_catalog_assignment(uuid,uuid,jsonb),
  public.preview_store_nfe_import(jsonb,integer,boolean),public.apply_store_nfe_import(uuid) from public,anon,authenticated,service_role;
grant execute on function public.preview_store_nfe_import(jsonb,integer,boolean),public.apply_store_nfe_import(uuid) to authenticated;

notify pgrst,'reload schema';
