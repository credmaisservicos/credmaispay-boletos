-- Imports (panel and API) could only create products, and an existing service could not be updated.
-- An optional kind ('product' default, or 'service') is accepted; services are created without stock control and an
-- import never switches an item between product and service. The catalog listing now reports kind.
create or replace function private.plan_store_product_import(p_store uuid,p_fields jsonb,p_mode text)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  v_name text:=nullif(trim(p_fields->>'name'),'');
  v_brand text:=nullif(trim(p_fields->>'brand'),'');
  v_sku text:=nullif(trim(p_fields->>'sku'),'');
  v_barcode text:=nullif(trim(p_fields->>'barcode'),'');
  v_description text:=nullif(trim(p_fields->>'description'),'');
  v_kind text:=nullif(lower(trim(p_fields->>'kind')),'');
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
  if p_fields-array['name','brand','sku','barcode','description','price_cents','cost_cents','kind']<>'{}'::jsonb then
    return '{"error":"unsupported_fields"}';
  end if;
  if exists(select 1 from jsonb_each(p_fields) f where jsonb_typeof(f.value)<>'null'
    and jsonb_typeof(f.value)<>case when f.key in ('price_cents','cost_cents') then 'number' else 'string' end)
    or (v_name is not null and length(v_name) not between 2 and 120) or length(v_brand)>80 or length(v_sku)>60
    or v_barcode !~ '^[0-9A-Za-z-]{4,40}$' or length(v_description)>2000 or v_kind not in ('product','service')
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
      'barcode',v_barcode,'description',v_description,'price_cents',v_price,'cost_cents',v_cost,'kind',coalesce(v_kind,'product')));
  end if;

  select * into v_item from public.store_products where id=v_target and store_id=p_store;
  if not found or not v_item.active then return '{"error":"inactive_or_service"}'; end if;
  -- The import never turns a product into a service or back: the stock rules differ.
  if v_kind is not null and v_kind<>v_item.kind then return '{"error":"kind_mismatch"}'; end if;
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

create or replace function private.apply_store_product_import_for_unit(p_store uuid,p_actor uuid,p_job_id uuid)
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

create or replace function public.list_store_api_resources(p_key_id uuid,p_resource text,p_since timestamptz,p_limit integer,
  p_before_at timestamptz,p_before_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid; v_scope text; v_result jsonb;
begin
  v_scope:=case p_resource when 'vendas' then 'vendas:ler' when 'antecipacoes' then 'antecipacoes:ler' when 'produtos' then 'produtos:ler'
    when 'clientes' then 'clientes:ler' when 'parcelas' then 'parcelas:ler' end;
  if v_scope is null or p_since is null or not isfinite(p_since) or p_limit is null or p_limit not between 1 and 100
    or (p_before_at is null)<>(p_before_id is null) or (p_before_at is not null and (not isfinite(p_before_at) or p_before_at<p_since)) then
    raise exception 'invalid page' using errcode='22023';
  end if;
  v_store:=private.store_api_read_unit(p_key_id,v_scope);
  with items as materialized (
    (select s.created_at,s.id,jsonb_build_object('id',s.id,'status',s.status,'created_at',s.created_at,
      'sale_amount_cents',s.sale_amount_cents,'protocol',a.protocol) as item
      from public.sales s join public.applications a on a.store_id=s.store_id and a.id=s.application_id
      where p_resource='vendas' and s.store_id=v_store and s.created_at>=p_since
      and (p_before_at is null or (s.created_at,s.id)<(p_before_at,p_before_id))
      order by s.created_at desc,s.id desc limit (p_limit+1))
    union all
    (select p.created_at,p.id,jsonb_build_object('id',p.id,'sale_id',p.sale_id,'status',p.status,'created_at',p.created_at,
      'completed_at',p.completed_at,'amount_cents',p.amount_cents,'gross_cents',p.gross_cents,'commission_cents',p.commission_cents)
      from public.store_payouts p where p_resource='antecipacoes' and p.store_id=v_store and p.source='advance' and p.created_at>=p_since
      and (p_before_at is null or (p.created_at,p.id)<(p_before_at,p_before_id))
      order by p.created_at desc,p.id desc limit (p_limit+1))
    union all
    (select p.created_at,p.id,jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'brand',p.brand,'barcode',p.barcode,
      'price_cents',p.price_cents,'kind',p.kind,'stock_qty',case when p.track_stock then p.stock_qty end,'active',p.active,
      'created_at',p.created_at,'updated_at',p.updated_at)
      from public.store_products p where p_resource='produtos' and p.store_id=v_store and p.created_at>=p_since
      and (p_before_at is null or (p.created_at,p.id)<(p_before_at,p_before_id))
      order by p.created_at desc,p.id desc limit (p_limit+1))
    union all
    (select c.created_at,c.id,jsonb_build_object('id',c.id,'cpf',c.cpf,'full_name',c.full_name,'phone',c.phone,
      'email',private.usable_customer_email(c.email),'created_at',c.created_at,'updated_at',c.updated_at)
      from public.customers c where p_resource='clientes' and c.store_id=v_store and c.archived_at is null and c.created_at>=p_since
      and (p_before_at is null or (c.created_at,c.id)<(p_before_at,p_before_id))
      order by c.created_at desc,c.id desc limit (p_limit+1))
    union all
    (select i.created_at,i.id,jsonb_build_object('id',i.id,'sale_id',i.sale_id,'number',i.installment_number,
      'due_on',i.due_on,'amount_cents',i.amount_cents,'status',i.status,'paid_at',i.paid_at,
      'overdue',i.status not in ('paid','cancelled') and i.due_on<(now() at time zone 'America/Sao_Paulo')::date,
      'boleto_url',i.boleto_url,'digitable_line',i.digitable_line,'created_at',i.created_at)
      from public.installments i
      where p_resource='parcelas' and i.store_id=v_store and i.created_at>=p_since
      and (p_before_at is null or (i.created_at,i.id)<(p_before_at,p_before_id))
      order by i.created_at desc,i.id desc limit (p_limit+1))
  ), page as materialized (
    select * from items order by created_at desc,id desc limit p_limit
  )
  select jsonb_build_object('data',coalesce((select jsonb_agg(item order by created_at desc,id desc) from page),'[]'::jsonb),
    'next_position',case when (select count(*) from items)>p_limit then
      (select jsonb_build_object('id',id,'created_at',created_at) from page order by created_at,id limit 1) end)
    into v_result;
  return v_result;
end;
$$;

notify pgrst,'reload schema';
