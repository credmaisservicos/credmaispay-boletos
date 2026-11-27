create or replace function private.valid_staff_permissions(p_permissions jsonb)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(p_permissions)='object'
    and p_permissions-array[
      'vender','financeiro','vendas_sensiveis','consultas','clientes','produtos',
      'propostas_ler','propostas_unidade','propostas_criar','propostas_complementar',
      'propostas_atribuir','propostas_aceite','propostas_exportar','vendas_concluir','vendas_cancelar',
      'clientes_ler','documentos_ler','clientes_editar','clientes_importar','clientes_exportar',
      'caixa_ler','caixa_lancar','repasses_ler','mensalidade_ler','mensalidade_pagar',
      'financeiro_ler','financeiro_exportar','produtos_ler','produtos_editar','produtos_importar',
      'estoque_ler','estoque_movimentar','etiquetas_gerar','agenda_ler','agenda_editar','pos_venda_ler',
      'pos_venda_editar','suporte_ler','suporte_editar','consultas_ler','consultas_fazer','consultas_recarregar'
    ]='{}'::jsonb and not jsonb_path_exists(p_permissions,'$.* ? (@.type() != "boolean")'),false)
$$;

alter policy import_jobs_unit_read on public.import_jobs using (
  store_id=(select private.current_store_id()) and (
    kind='customers' and (select private.store_can('clientes_importar'))
    or kind='products' and (select private.store_can('produtos_importar'))
  )
);

create index store_products_import_barcode_idx on public.store_products(store_id,barcode) where barcode is not null;
create index store_products_import_name_brand_idx on public.store_products(store_id,lower(trim(name)),coalesce(lower(trim(brand)),''));

create function private.plan_store_product_import(p_store uuid,p_fields jsonb,p_mode text)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  v_name text:=nullif(trim(p_fields->>'name'),'');
  v_brand text:=nullif(trim(p_fields->>'brand'),'');
  v_sku text:=nullif(trim(p_fields->>'sku'),'');
  v_barcode text:=nullif(trim(p_fields->>'barcode'),'');
  v_description text:=nullif(trim(p_fields->>'description'),'');
  v_price bigint;
  v_cost bigint;
  v_sku_match uuid;
  v_barcode_matches uuid[];
  v_name_matches uuid[];
  v_target uuid;
  v_item public.store_products;
  v_old jsonb;
  v_new jsonb;
begin
  if p_fields-array['name','brand','sku','barcode','description','price_cents','cost_cents']<>'{}'::jsonb then
    return '{"error":"unsupported_fields"}';
  end if;
  if exists(select 1 from jsonb_each(p_fields) f where jsonb_typeof(f.value)<>'null'
    and jsonb_typeof(f.value)<>case when f.key in ('price_cents','cost_cents') then 'number' else 'string' end)
    or (v_name is not null and length(v_name) not between 2 and 120) or length(v_brand)>80 or length(v_sku)>60
    or v_barcode !~ '^[0-9A-Za-z-]{4,40}$' or length(v_description)>2000
    or (p_fields->>'price_cents') !~ '^[1-9][0-9]{0,10}$' or (p_fields->>'cost_cents') !~ '^(0|[1-9][0-9]{0,10})$' then
    return '{"error":"invalid_fields"}';
  end if;
  v_price:=(p_fields->>'price_cents')::bigint;
  v_cost:=(p_fields->>'cost_cents')::bigint;
  if v_sku is null and v_barcode is null and v_name is null then
    return '{"error":"missing_identity"}';
  end if;

  if v_sku is not null then
    select p.id into v_sku_match from public.store_products p where p.store_id=p_store and lower(p.sku)=lower(v_sku);
  end if;
  if v_barcode is not null then
    select array(select p.id from public.store_products p where p.store_id=p_store and p.barcode=v_barcode limit 2) into v_barcode_matches;
  end if;
  if cardinality(v_barcode_matches)>1 or (v_sku_match is not null and v_barcode_matches[1]<>v_sku_match) then
    return '{"error":"ambiguous_identity"}';
  end if;
  v_target:=coalesce(v_sku_match,v_barcode_matches[1]);
  if v_target is null and v_name is not null then
    select array(select p.id from public.store_products p where p.store_id=p_store and lower(trim(p.name))=lower(v_name)
      and coalesce(lower(trim(p.brand)),'')=coalesce(lower(v_brand),'') limit 2) into v_name_matches;
    if cardinality(v_name_matches)>1 then return '{"error":"ambiguous_identity"}'; end if;
    v_target:=v_name_matches[1];
  end if;

  if v_target is null then
    if v_name is null or v_price is null then return '{"error":"missing_new_product_fields"}'; end if;
    return jsonb_build_object('action','create','next',jsonb_build_object('name',v_name,'brand',v_brand,'sku',v_sku,
      'barcode',v_barcode,'description',v_description,'price_cents',v_price,'cost_cents',v_cost));
  end if;

  select * into v_item from public.store_products where id=v_target and store_id=p_store;
  if not found or not v_item.active or v_item.kind<>'product' then return '{"error":"inactive_or_service"}'; end if;
  v_old:=jsonb_build_object('name',v_item.name,'brand',v_item.brand,'sku',v_item.sku,'barcode',v_item.barcode,
    'description',v_item.description,'price_cents',v_item.price_cents,'cost_cents',v_item.cost_cents);
  if p_mode='fill_missing' then
    v_name:=v_item.name;
    v_brand:=coalesce(v_item.brand,v_brand);
    v_sku:=coalesce(v_item.sku,v_sku);
    v_barcode:=coalesce(v_item.barcode,v_barcode);
    if nullif(trim(v_item.description),'') is not null or v_description is null then v_description:=v_item.description; end if;
    v_price:=v_item.price_cents;
    v_cost:=coalesce(v_item.cost_cents,v_cost);
  else
    v_name:=coalesce(v_name,v_item.name);
    v_brand:=coalesce(v_brand,v_item.brand);
    v_sku:=coalesce(v_sku,v_item.sku);
    v_barcode:=coalesce(v_barcode,v_item.barcode);
    v_description:=coalesce(v_description,v_item.description);
    v_price:=coalesce(v_price,v_item.price_cents);
    v_cost:=coalesce(v_cost,v_item.cost_cents);
  end if;
  if v_price<>v_item.price_cents and not private.can_change_network_product_price(v_item) then
    return '{"error":"network_price_locked"}';
  end if;
  if v_price<=v_item.entry_cents then return '{"error":"price_below_entry"}'; end if;
  v_new:=jsonb_build_object('name',v_name,'brand',v_brand,'sku',v_sku,'barcode',v_barcode,
    'description',v_description,'price_cents',v_price,'cost_cents',v_cost);
  return jsonb_build_object('action',case when v_new=v_old then 'skip' else 'update' end,'target_id',v_target,'before',v_old,'next',v_new);
end;
$$;

create function public.preview_store_product_import(p_rows jsonb,p_mode text default 'fill_missing')
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job uuid;
begin
  if v_actor is null or v_store is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  if p_mode is null or p_mode not in ('fill_missing','overwrite') or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid product import input' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) x where jsonb_typeof(x)<>'object' or octet_length(x::text)>65536) then
    raise exception 'invalid product import batch' using errcode='22023';
  end if;
  insert into public.import_jobs(store_id,kind,origin,mode,total_rows,created_by)
  values(v_store,'products','json',p_mode,jsonb_array_length(p_rows),v_actor) returning id into v_job;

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

create function public.apply_store_product_import(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job public.import_jobs;
  v_created integer; v_updated integer; v_skipped integer; v_rows integer; v_niche text; v_result jsonb;
begin
  if v_actor is null or v_store is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  select * into v_job from public.import_jobs where id=p_job_id and store_id=v_store and kind='products' for update;
  if not found then raise exception 'product import not found' using errcode='42501'; end if;
  if v_job.status='completed' then
    return jsonb_build_object('created',v_job.created_rows,'updated',v_job.updated_rows,'skipped',v_job.skipped_rows,'rejected',v_job.rejected_rows);
  end if;
  if v_job.status<>'staged' then raise exception 'invalid product import status' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('product-import:'||v_store::text,0));
  perform 1 from public.import_rows r where r.job_id=v_job.id and r.store_id=v_store
    and r.created_at>statement_timestamp()-interval '720 hours' order by r.row_number for update;
  get diagnostics v_rows=row_count;
  if v_rows<>v_job.total_rows then raise exception 'product import preview expired' using errcode='P0D05'; end if;
  perform 1 from public.store_products p where p.store_id=v_store and p.id in (
    select (r.normalized_fields->>'target_id')::uuid from public.import_rows r where r.job_id=v_job.id and r.status='staged'
  ) order by p.id for update;
  if exists(select 1 from public.import_rows r where r.job_id=v_job.id and r.status='staged'
      and private.plan_store_product_import(v_store,r.fields,v_job.mode) is distinct from r.normalized_fields) then
    raise exception 'catalog changed after product import preview' using errcode='P0D05';
  end if;

  select case when segment='otica' then segment end into v_niche from public.stores where id=v_store;
  insert into public.store_products(store_id,created_by,niche,installment_count,name,brand,sku,barcode,description,price_cents,cost_cents)
  select v_store,v_actor,v_niche,least(6,private.store_max_installments(v_store)),p.name,p.brand,p.sku,p.barcode,p.description,p.price_cents,p.cost_cents
  from public.import_rows r cross join lateral jsonb_to_record(r.normalized_fields->'next')
    p(name text,brand text,sku text,barcode text,description text,price_cents bigint,cost_cents bigint)
  where r.job_id=v_job.id and r.status='staged' and r.proposed_action='create'
  on conflict(store_id,lower(sku)) where sku is not null do nothing;
  get diagnostics v_created=row_count;

  update public.store_products p set name=x.name,brand=x.brand,sku=x.sku,barcode=x.barcode,description=x.description,
    price_cents=x.price_cents,cost_cents=x.cost_cents,updated_at=now()
  from public.import_rows r cross join lateral jsonb_to_record(r.normalized_fields->'next')
    x(name text,brand text,sku text,barcode text,description text,price_cents bigint,cost_cents bigint)
  where r.job_id=v_job.id and r.status='staged' and r.proposed_action='update' and p.store_id=v_store and p.id=(r.normalized_fields->>'target_id')::uuid;
  get diagnostics v_updated=row_count;
  select count(*) into v_skipped from public.import_rows where job_id=v_job.id and status='staged' and proposed_action='skip';
  if v_created+v_updated+v_skipped+v_job.rejected_rows<>v_job.total_rows then
    raise exception 'catalog changed during product import' using errcode='P0D05';
  end if;

  update public.import_rows set status=case when proposed_action='skip' then 'skipped' else 'applied' end where job_id=v_job.id and status='staged';
  update public.import_jobs set status='completed',created_rows=v_created,updated_rows=v_updated,skipped_rows=v_skipped where id=v_job.id;
  v_result:=jsonb_build_object('created',v_created,'updated',v_updated,'skipped',v_skipped,'rejected',v_job.rejected_rows);
  insert into public.audit_events(store_id,actor_id,event_type,details) values(v_store,v_actor,'import.products_applied',
    v_result||jsonb_build_object('job_id',v_job.id,'mode',v_job.mode,'origin',v_job.origin));
  return v_result;
end;
$$;

revoke all on function private.plan_store_product_import(uuid,jsonb,text),public.preview_store_product_import(jsonb,text),
  public.apply_store_product_import(uuid) from public,anon,authenticated,service_role;
grant execute on function public.preview_store_product_import(jsonb,text),public.apply_store_product_import(uuid) to authenticated;
