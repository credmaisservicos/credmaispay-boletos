alter table public.import_rows add column source_line integer check(source_line between 1 and 9999999);

-- Keep physical spreadsheet positions outside the product fields compared on confirmation.
alter function public.preview_store_product_import(jsonb,text,text) set schema private;
revoke all on function private.preview_store_product_import(jsonb,text,text) from public,anon,authenticated,service_role;

create function public.preview_store_product_import(p_rows jsonb,p_mode text,p_origin text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_rows jsonb; v_job uuid;
begin
  if (select auth.uid()) is null or (select private.current_store_id()) is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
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

revoke all on function public.preview_store_product_import(jsonb,text,text) from public,anon,authenticated,service_role;
grant execute on function public.preview_store_product_import(jsonb,text,text) to authenticated;

create function private.plan_store_customer_import_with_observation(p_store uuid,p_fields jsonb,p_mode text)
returns jsonb language plpgsql stable set search_path='' as $$
declare v_plan jsonb:=private.plan_store_customer_import(p_store,p_fields-'observation',p_mode);
  v_note text:=nullif(trim(p_fields->>'observation'),'');
begin
  if v_plan ? 'error' or not (p_fields ? 'observation') or jsonb_typeof(p_fields->'observation')='null' then return v_plan; end if;
  if jsonb_typeof(p_fields->'observation') is distinct from 'string' or length(v_note)>1000 then
    return '{"error":"invalid_observation"}';
  end if;
  if v_note is null then return v_plan; end if;
  if not ((select private.store_can('clientes_editar')) and (select private.store_can('clientes_ler'))) then
    return '{"error":"observation_access_required"}';
  end if;
  if exists(select 1 from public.store_customer_notes n where n.store_id=p_store and n.customer_id=(v_plan->>'target_id')::uuid
    and n.kind='nota' and trim(n.body)=v_note) then return v_plan; end if;
  return v_plan||jsonb_build_object('action',case when v_plan->>'action'='skip' then 'update' else v_plan->>'action' end,'observation',v_note);
end;
$$;

revoke all on function private.plan_store_customer_import_with_observation(uuid,jsonb,text) from public,anon,authenticated,service_role;

create or replace function public.preview_store_customer_import(p_rows jsonb,p_basis_confirmed boolean,p_mode text,p_origin text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job uuid;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_importar')) or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'customer import access required' using errcode='42501';
  end if;
  if p_basis_confirmed is distinct from true then raise exception 'store declaration required' using errcode='22023'; end if;
  if p_origin is null or p_origin not in('spreadsheet','json') or p_mode is null or p_mode not in ('fill_missing','overwrite') or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid customer import input' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) x where jsonb_typeof(x)<>'object' or octet_length(x::text)>65536) then
    raise exception 'invalid customer import batch' using errcode='22023';
  end if;
  insert into public.import_jobs(store_id,kind,origin,mode,total_rows,created_by,legal_basis_code,legal_basis_confirmed_at)
  values(v_store,'customers',p_origin,p_mode,jsonb_array_length(p_rows),v_actor,'declared_by_store',now()) returning id into v_job;

  with planned as materialized (
    select x.fields,x.row_number,private.plan_store_customer_import_with_observation(v_store,x.fields,p_mode) as plan
    from jsonb_array_elements(p_rows) with ordinality x(fields,row_number)
  ), checked as (
    select p.*,coalesce(p.plan->>'error',case when count(*) over(partition by p.plan#>>'{next,cpf}')>1 then 'duplicate_cpf' end) as issue
    from planned p
  )
  insert into public.import_rows(job_id,store_id,row_number,fields,normalized_fields,proposed_action,status,error_codes)
  select v_job,v_store,row_number,fields,case when issue is null then plan end,case when issue is null then plan->>'action' end,
    case when issue is null then 'staged' else 'rejected' end,case when issue is null then '{}' else array[issue] end from checked;
  update public.import_jobs set rejected_rows=(select count(*) from public.import_rows where job_id=v_job and status='rejected') where id=v_job;
  return v_job;
end;
$$;

create or replace function public.apply_store_customer_import(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job public.import_jobs;
  v_notes integer; v_created integer; v_updated integer; v_skipped integer; v_rows integer; v_cpf text; v_result jsonb;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_importar')) or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'customer import access required' using errcode='42501';
  end if;
  select * into v_job from public.import_jobs where id=p_job_id and store_id=v_store and kind='customers'
    and created_by=v_actor and legal_basis_code='declared_by_store' for update;
  if not found then raise exception 'customer import not found' using errcode='42501'; end if;
  if v_job.status='completed' then
    return jsonb_build_object('created',v_job.created_rows,'updated',v_job.updated_rows,'skipped',v_job.skipped_rows,'rejected',v_job.rejected_rows);
  end if;
  if v_job.status<>'staged' then raise exception 'invalid customer import status' using errcode='22023'; end if;

  perform 1 from public.import_rows r where r.job_id=v_job.id and r.store_id=v_store
    and r.created_at>statement_timestamp()-interval '720 hours' order by r.row_number for update;
  get diagnostics v_rows=row_count;
  if v_rows<>v_job.total_rows then raise exception 'customer import preview expired' using errcode='P0D05'; end if;
  for v_cpf in select distinct r.normalized_fields#>>'{next,cpf}' from public.import_rows r
    where r.job_id=v_job.id and r.status='staged' order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  end loop;
  perform 1 from public.customers c where c.store_id=v_store and c.id in (
    select (r.normalized_fields->>'target_id')::uuid from public.import_rows r where r.job_id=v_job.id and r.status='staged'
  ) order by c.id for update;
  if exists(select 1 from public.import_rows r where r.job_id=v_job.id and r.status='staged'
      and private.plan_store_customer_import_with_observation(v_store,r.fields,v_job.mode) is distinct from r.normalized_fields) then
    raise exception 'customer changed after import preview' using errcode='P0D05';
  end if;

  insert into public.customers(store_id,created_by,cpf,full_name,phone,email,birth_date,postal_code,address_line,address_number,
    address_complement,neighborhood,city,state,occupation,monthly_income_cents)
  select v_store,v_actor,x.cpf,x.full_name,x.phone,x.email,x.birth_date,x.postal_code,x.address_line,x.address_number,
    x.address_complement,x.neighborhood,x.city,x.state,x.occupation,x.monthly_income_cents
  from public.import_rows r cross join lateral jsonb_populate_record(null::public.customers,r.normalized_fields->'next') x
  where r.job_id=v_job.id and r.status='staged' and r.proposed_action='create'
  on conflict(store_id,cpf) do nothing;
  get diagnostics v_created=row_count;

  update public.customers c set full_name=x.full_name,phone=x.phone,email=x.email,birth_date=x.birth_date,postal_code=x.postal_code,
    address_line=x.address_line,address_number=x.address_number,address_complement=x.address_complement,neighborhood=x.neighborhood,
    city=x.city,state=x.state,occupation=x.occupation,monthly_income_cents=x.monthly_income_cents,updated_at=now()
  from public.import_rows r cross join lateral jsonb_populate_record(null::public.customers,r.normalized_fields->'next') x
  where r.job_id=v_job.id and r.status='staged' and r.proposed_action='update' and c.store_id=v_store and c.cpf=x.cpf;
  get diagnostics v_updated=row_count;
  select count(*) into v_skipped from public.import_rows where job_id=v_job.id and status='staged' and proposed_action='skip';
  if v_created+v_updated+v_skipped+v_job.rejected_rows<>v_job.total_rows then
    raise exception 'customer catalog changed during import' using errcode='P0D05';
  end if;

  insert into public.store_customer_notes(store_id,customer_id,kind,body,created_by)
  select v_store,c.id,'nota',r.normalized_fields->>'observation',v_actor
  from public.import_rows r join public.customers c on c.store_id=v_store and c.cpf=r.normalized_fields#>>'{next,cpf}'
  where r.job_id=v_job.id and r.status='staged' and r.normalized_fields ? 'observation'
    and not exists(select 1 from public.store_customer_notes n where n.store_id=v_store and n.customer_id=c.id
      and n.kind='nota' and trim(n.body)=r.normalized_fields->>'observation');
  get diagnostics v_notes=row_count;

  update public.import_rows set status=case when proposed_action='skip' then 'skipped' else 'applied' end where job_id=v_job.id and status='staged';
  update public.import_jobs set status='completed',created_rows=v_created,updated_rows=v_updated,skipped_rows=v_skipped where id=v_job.id;
  v_result:=jsonb_build_object('created',v_created,'updated',v_updated,'skipped',v_skipped,'rejected',v_job.rejected_rows);
  insert into public.audit_events(store_id,actor_id,event_type,details) values(v_store,v_actor,'import.customers_applied',
    v_result||jsonb_build_object('job_id',v_job.id,'mode',v_job.mode,'origin',v_job.origin,'observations_added',v_notes));
  return v_result;
end;
$$;

create or replace function public.save_store_import_column_model(p_kind text,p_name text,p_columns jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_id uuid; v_name text:=trim(p_name);
  v_allowed text[]; v_keys integer; v_targets integer;
begin
  if p_kind is null or p_kind not in('customers','products') then raise exception 'invalid import kind' using errcode='22023'; end if;
  if v_actor is null or v_store is null or not private.store_can(case when p_kind='customers' then 'clientes_importar' else 'produtos_importar' end) then
    raise exception 'import model access required' using errcode='42501';
  end if;
  if v_name is null or length(v_name) not between 2 and 60 or v_name ~ '[[:cntrl:]]'
    or jsonb_typeof(p_columns) is distinct from 'object' or octet_length(p_columns::text)>12000 then
    raise exception 'invalid import model' using errcode='22023';
  end if;
  v_allowed:=case when p_kind='customers' then array['cpf','full_name','phone','email','birth_date','postal_code','address_line',
      'address_number','address_complement','neighborhood','city','state','occupation','monthly_income_cents','person_type','cnpj','observation']
    else array['name','brand','sku','barcode','description','price_cents','cost_cents'] end;
  select count(*), count(distinct c.value) filter(where c.value<>'' ) into v_keys,v_targets from jsonb_each_text(p_columns) c;
  if v_keys not between 1 and 64 or v_targets=0
    or exists(select 1 from jsonb_each(p_columns) c where c.key !~ '^[a-z0-9]{1,80}$' or jsonb_typeof(c.value)<>'string')
    or exists(select 1 from jsonb_each_text(p_columns) c where c.value<>'' and not (c.value=any(v_allowed)))
    or v_targets<>(select count(*) from jsonb_each_text(p_columns) c where c.value<>'') then
    raise exception 'invalid import columns' using errcode='22023';
  end if;
  insert into public.import_column_models(store_id,kind,name,columns,created_by,updated_by)
  values(v_store,p_kind,v_name,p_columns,v_actor,v_actor)
  on conflict(store_id,kind,lower(name)) do update set name=excluded.name,columns=excluded.columns,updated_by=v_actor,updated_at=now()
  returning id into v_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'import.column_model_saved',jsonb_build_object('model_id',v_id,'kind',p_kind,'mapped_fields',v_targets));
  return v_id;
end;
$$;

create or replace function public.export_store_import_errors(p_job_id uuid)
returns table(row_number integer, source_line integer, error_codes text[])
language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job public.import_jobs; v_count integer;
begin
  if v_actor is null or v_store is null then raise exception 'store import access required' using errcode='42501'; end if;
  select j.* into v_job from public.import_jobs j where j.id=p_job_id and j.store_id=v_store and (
    j.kind='customers' and j.created_by=v_actor and (select private.store_can('clientes_importar'))
    or j.kind='products' and (select private.store_can('produtos_importar'))
  );
  if not found then raise exception 'import batch unavailable' using errcode='42501'; end if;

  perform 1 from public.import_rows r where r.job_id=v_job.id and r.store_id=v_store
    and r.created_at>statement_timestamp()-interval '720 hours' order by r.row_number for share;
  get diagnostics v_count=row_count;
  if v_count<>v_job.total_rows then raise exception 'import report expired' using errcode='P0D05'; end if;

  return query select r.row_number,coalesce(r.source_line,case when (r.fields->>'line') ~ '^[1-9][0-9]{0,6}$' then (r.fields->>'line')::integer
      when v_job.origin='json' then r.row_number end),r.error_codes
  from public.import_rows r where r.job_id=v_job.id and r.store_id=v_store and r.status='rejected' order by r.row_number;
  get diagnostics v_count=row_count;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'data.exported',jsonb_build_object('scope','loja/importacoes/erros','job_id',v_job.id,'kind',v_job.kind,'row_count',v_count));
end;
$$;

notify pgrst,'reload schema';
