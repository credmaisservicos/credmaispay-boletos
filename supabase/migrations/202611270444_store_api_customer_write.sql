-- Use the same customer validation, contact protection and audit pipeline for sessions and API keys.

create function private.plan_store_customer_import_for_actor(p_store uuid,p_fields jsonb,p_mode text,p_actor uuid,p_can_read boolean,p_sees_all boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  v_cpf text:=regexp_replace(coalesce(p_fields->>'cpf',''),'\D','','g');
  v_name text:=nullif(trim(p_fields->>'full_name'),'');
  v_phone text:=nullif(regexp_replace(coalesce(p_fields->>'phone',''),'\D','','g'),'');
  v_email text:=nullif(trim(p_fields->>'email'),'');
  v_birth text:=nullif(trim(p_fields->>'birth_date'),'');
  v_postal text:=nullif(regexp_replace(coalesce(p_fields->>'postal_code',''),'\D','','g'),'');
  v_state text:=nullif(upper(trim(p_fields->>'state')),'');
  v_income text:=p_fields->>'monthly_income_cents';
  v_date date;
  v_customer public.customers;
  v_previous jsonb;
  v_next jsonb;
begin
  if coalesce(nullif(p_fields->>'person_type',''),'pf')<>'pf' then return '{"error":"pf_only"}'; end if;
  if p_fields-array['line','person_type','cpf','full_name','phone','email','birth_date','postal_code','address_line',
    'address_number','address_complement','neighborhood','city','state','occupation','monthly_income_cents']<>'{}'::jsonb then
    return '{"error":"unsupported_fields"}';
  end if;
  if not private.valid_cpf(v_cpf) then return '{"error":"invalid_cpf"}'; end if;
  if exists(select 1 from jsonb_each(p_fields) f where jsonb_typeof(f.value)<>'null' and jsonb_typeof(f.value)<>
      case when f.key in('line','monthly_income_cents') then 'number' else 'string' end)
    or (v_name is not null and length(v_name) not between 2 and 180) or v_name='Titular anonimizado' or v_phone !~ '^[0-9]{10,11}$'
    or (v_email is not null and (length(v_email)>254 or private.usable_customer_email(v_email) is null))
    or v_postal !~ '^[0-9]{8}$' or v_state !~ '^[A-Z]{2}$' or v_income !~ '^(0|[1-9][0-9]{0,10})$'
    or length(trim(p_fields->>'address_line'))>180 or length(trim(p_fields->>'address_number'))>30
    or length(trim(p_fields->>'address_complement'))>100 or length(trim(p_fields->>'neighborhood'))>100
    or length(trim(p_fields->>'city'))>100 or length(trim(p_fields->>'occupation'))>120 then
    return '{"error":"invalid_fields"}';
  end if;
  if v_birth is not null then
    if v_birth ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' then v_birth:=substr(v_birth,7,4)||'-'||substr(v_birth,4,2)||'-'||left(v_birth,2); end if;
    if v_birth !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"error":"invalid_birth_date"}'; end if;
    begin v_date:=v_birth::date; exception when datetime_field_overflow then return '{"error":"invalid_birth_date"}'; end;
    if v_date<date '1900-01-01' or v_date>=(now() at time zone 'America/Sao_Paulo')::date then return '{"error":"invalid_birth_date"}'; end if;
  end if;
  v_next:=jsonb_build_object('cpf',v_cpf,'full_name',v_name,'phone',v_phone,'email',v_email,'birth_date',v_date,
    'postal_code',v_postal,'address_line',nullif(trim(p_fields->>'address_line'),''),'address_number',nullif(trim(p_fields->>'address_number'),''),
    'address_complement',nullif(trim(p_fields->>'address_complement'),''),'neighborhood',nullif(trim(p_fields->>'neighborhood'),''),
    'city',nullif(trim(p_fields->>'city'),''),'state',v_state,'occupation',nullif(trim(p_fields->>'occupation'),''),'monthly_income_cents',v_income::bigint);
  select * into v_customer from public.customers where store_id=p_store and cpf=v_cpf;
  if not found then
    if v_name is null or v_phone is null then return '{"error":"missing_new_customer_fields"}'; end if;
    if private.crm_contact_locked(v_cpf) and not exists(select 1 from public.customers c where c.cpf=v_cpf
      and regexp_replace(c.phone,'\D','','g')=v_phone and lower(trim(c.email)) is not distinct from lower(v_email)) then
      return '{"error":"contact_verification_required"}';
    end if;
    return jsonb_build_object('action','create','next',v_next);
  end if;

  if v_customer.archived_at is not null or v_customer.full_name='Titular anonimizado' or not p_can_read
    or not (p_sees_all or v_customer.created_by=p_actor
      or exists(select 1 from public.applications a where a.customer_id=v_customer.id and a.store_id=p_store and a.created_by=p_actor)) then
    return '{"error":"record_unavailable"}';
  end if;
  select jsonb_object_agg(f.key, to_jsonb(v_customer)->f.key) into v_previous from jsonb_each(v_next) f;
  select jsonb_object_agg(f.key,case when f.value='null'::jsonb
      or (p_mode='fill_missing' and v_previous->f.key<>'null'::jsonb and nullif(trim(v_previous->>f.key),'') is not null
        and not (f.key='email' and private.is_legacy_customer_import_email(v_cpf,v_customer.email)))
    then v_previous->f.key else f.value end) into v_next from jsonb_each(v_next) f;
  if private.crm_contact_locked(v_cpf) and (
    regexp_replace(v_customer.phone,'\D','','g') is distinct from regexp_replace(v_next->>'phone','\D','','g')
    or lower(trim(v_customer.email)) is distinct from lower(trim(v_next->>'email'))
  ) then return '{"error":"contact_verification_required"}'; end if;
  return jsonb_build_object('action',case when v_next=v_previous then 'skip' else 'update' end,'target_id',v_customer.id,'before',v_previous,'next',v_next);
end;
$$;

create function private.plan_store_customer_import_with_note_for_actor(p_store uuid,p_fields jsonb,p_mode text,p_actor uuid,
  p_can_read boolean,p_sees_all boolean,p_can_note boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare v_plan jsonb:=private.plan_store_customer_import_for_actor(p_store,p_fields-'observation',p_mode,p_actor,p_can_read,p_sees_all);
  v_note text:=nullif(trim(p_fields->>'observation'),'');
begin
  if v_plan ? 'error' or not (p_fields ? 'observation') or jsonb_typeof(p_fields->'observation')='null' then return v_plan; end if;
  if jsonb_typeof(p_fields->'observation') is distinct from 'string' or length(v_note)>1000 then
    return '{"error":"invalid_observation"}';
  end if;
  if v_note is null then return v_plan; end if;
  if not p_can_note then
    return '{"error":"observation_access_required"}';
  end if;
  if exists(select 1 from public.store_customer_notes n where n.store_id=p_store and n.customer_id=(v_plan->>'target_id')::uuid
    and n.kind='nota' and trim(n.body)=v_note) then return v_plan; end if;
  return v_plan||jsonb_build_object('action',case when v_plan->>'action'='skip' then 'update' else v_plan->>'action' end,'observation',v_note);
end;
$$;

create function private.stage_store_customer_import(p_store uuid,p_actor uuid,p_rows jsonb,p_mode text,p_origin text,
  p_can_read boolean,p_sees_all boolean,p_can_note boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_job uuid;
begin
  if p_origin is null or p_origin not in('spreadsheet','json','api') or p_mode is null or p_mode not in ('fill_missing','overwrite') or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid customer import input' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) x where jsonb_typeof(x)<>'object' or octet_length(x::text)>65536) then
    raise exception 'invalid customer import batch' using errcode='22023';
  end if;
  insert into public.import_jobs(store_id,kind,origin,mode,total_rows,created_by,legal_basis_code,legal_basis_confirmed_at)
  values(p_store,'customers',p_origin,p_mode,jsonb_array_length(p_rows),p_actor,'declared_by_store',now()) returning id into v_job;

  with planned as materialized (
    select x.fields,x.row_number,private.plan_store_customer_import_with_note_for_actor(p_store,x.fields,p_mode,p_actor,p_can_read,p_sees_all,p_can_note) as plan
    from jsonb_array_elements(p_rows) with ordinality x(fields,row_number)
  ), checked as (
    select p.*,coalesce(p.plan->>'error',case when count(*) over(partition by p.plan#>>'{next,cpf}')>1 then 'duplicate_cpf' end) as issue
    from planned p
  )
  insert into public.import_rows(job_id,store_id,row_number,fields,normalized_fields,proposed_action,status,error_codes)
  select v_job,p_store,row_number,fields,case when issue is null then plan end,case when issue is null then plan->>'action' end,
    case when issue is null then 'staged' else 'rejected' end,case when issue is null then '{}' else array[issue] end from checked;
  update public.import_jobs set rejected_rows=(select count(*) from public.import_rows where job_id=v_job and status='rejected') where id=v_job;
  return v_job;
end;
$$;

create function private.apply_store_customer_import_for_unit(p_store uuid,p_actor uuid,p_job_id uuid,
  p_can_read boolean,p_sees_all boolean,p_can_note boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_job public.import_jobs;
  v_notes integer; v_created integer; v_updated integer; v_skipped integer; v_rows integer; v_cpf text; v_result jsonb;
begin
  select * into v_job from public.import_jobs where id=p_job_id and store_id=p_store and kind='customers'
    and created_by=p_actor and legal_basis_code='declared_by_store' for update;
  if not found then raise exception 'customer import not found' using errcode='42501'; end if;
  if v_job.status='completed' then
    return jsonb_build_object('created',v_job.created_rows,'updated',v_job.updated_rows,'skipped',v_job.skipped_rows,'rejected',v_job.rejected_rows);
  end if;
  if v_job.status<>'staged' then raise exception 'invalid customer import status' using errcode='22023'; end if;

  perform 1 from public.import_rows r where r.job_id=v_job.id and r.store_id=p_store
    and r.created_at>statement_timestamp()-interval '720 hours' order by r.row_number for update;
  get diagnostics v_rows=row_count;
  if v_rows<>v_job.total_rows then raise exception 'customer import preview expired' using errcode='P0D05'; end if;
  for v_cpf in select distinct r.normalized_fields#>>'{next,cpf}' from public.import_rows r
    where r.job_id=v_job.id and r.status='staged' order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  end loop;
  perform 1 from public.customers c where c.store_id=p_store and c.id in (
    select (r.normalized_fields->>'target_id')::uuid from public.import_rows r where r.job_id=v_job.id and r.status='staged'
  ) order by c.id for update;
  if exists(select 1 from public.import_rows r where r.job_id=v_job.id and r.status='staged'
      and private.plan_store_customer_import_with_note_for_actor(p_store,r.fields,v_job.mode,p_actor,p_can_read,p_sees_all,p_can_note) is distinct from r.normalized_fields) then
    raise exception 'customer changed after import preview' using errcode='P0D05';
  end if;

  insert into public.customers(store_id,created_by,cpf,full_name,phone,email,birth_date,postal_code,address_line,address_number,
    address_complement,neighborhood,city,state,occupation,monthly_income_cents)
  select p_store,p_actor,x.cpf,x.full_name,x.phone,x.email,x.birth_date,x.postal_code,x.address_line,x.address_number,
    x.address_complement,x.neighborhood,x.city,x.state,x.occupation,x.monthly_income_cents
  from public.import_rows r cross join lateral jsonb_populate_record(null::public.customers,r.normalized_fields->'next') x
  where r.job_id=v_job.id and r.status='staged' and r.proposed_action='create'
  on conflict(store_id,cpf) do nothing;
  get diagnostics v_created=row_count;

  update public.customers c set full_name=x.full_name,phone=x.phone,email=x.email,birth_date=x.birth_date,postal_code=x.postal_code,
    address_line=x.address_line,address_number=x.address_number,address_complement=x.address_complement,neighborhood=x.neighborhood,
    city=x.city,state=x.state,occupation=x.occupation,monthly_income_cents=x.monthly_income_cents,updated_at=now()
  from public.import_rows r cross join lateral jsonb_populate_record(null::public.customers,r.normalized_fields->'next') x
  where r.job_id=v_job.id and r.status='staged' and r.proposed_action='update' and c.store_id=p_store and c.cpf=x.cpf;
  get diagnostics v_updated=row_count;
  select count(*) into v_skipped from public.import_rows where job_id=v_job.id and status='staged' and proposed_action='skip';
  if v_created+v_updated+v_skipped+v_job.rejected_rows<>v_job.total_rows then
    raise exception 'customer catalog changed during import' using errcode='P0D05';
  end if;

  insert into public.store_customer_notes(store_id,customer_id,kind,body,created_by)
  select p_store,c.id,'nota',r.normalized_fields->>'observation',p_actor
  from public.import_rows r join public.customers c on c.store_id=p_store and c.cpf=r.normalized_fields#>>'{next,cpf}'
  where r.job_id=v_job.id and r.status='staged' and r.normalized_fields ? 'observation'
    and not exists(select 1 from public.store_customer_notes n where n.store_id=p_store and n.customer_id=c.id
      and n.kind='nota' and trim(n.body)=r.normalized_fields->>'observation');
  get diagnostics v_notes=row_count;

  update public.import_rows set status=case when proposed_action='skip' then 'skipped' else 'applied' end where job_id=v_job.id and status='staged';
  update public.import_jobs set status='completed',created_rows=v_created,updated_rows=v_updated,skipped_rows=v_skipped where id=v_job.id;
  v_result:=jsonb_build_object('created',v_created,'updated',v_updated,'skipped',v_skipped,'rejected',v_job.rejected_rows);
  insert into public.audit_events(store_id,actor_id,event_type,details) values(p_store,p_actor,'import.customers_applied',
    v_result||jsonb_build_object('job_id',v_job.id,'mode',v_job.mode,'origin',v_job.origin,'observations_added',v_notes));
  return v_result;
end;
$$;

create or replace function private.plan_store_customer_import(p_store uuid,p_fields jsonb,p_mode text)
returns jsonb language sql stable set search_path='' as $$
  select private.plan_store_customer_import_for_actor(p_store,p_fields,p_mode,(select auth.uid()),
    (select private.store_can('clientes_ler')),(select private.store_sees_all()));
$$;

create or replace function private.plan_store_customer_import_with_observation(p_store uuid,p_fields jsonb,p_mode text)
returns jsonb language sql stable set search_path='' as $$
  select private.plan_store_customer_import_with_note_for_actor(p_store,p_fields,p_mode,(select auth.uid()),
    (select private.store_can('clientes_ler')),(select private.store_sees_all()),
    ((select private.store_can('clientes_editar')) and (select private.store_can('clientes_ler'))));
$$;

create or replace function public.preview_store_customer_import(p_rows jsonb,p_basis_confirmed boolean,p_mode text,p_origin text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_can_read boolean;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_importar'))
    or coalesce(public.store_billing_block(v_store),true) then raise exception 'customer import access required' using errcode='42501'; end if;
  if p_basis_confirmed is distinct from true then raise exception 'store declaration required' using errcode='22023'; end if;
  if p_origin is null or p_origin not in ('spreadsheet','json') then raise exception 'invalid origin' using errcode='22023'; end if;
  v_can_read:=private.store_can('clientes_ler');
  return private.stage_store_customer_import(v_store,v_actor,p_rows,p_mode,p_origin,
    v_can_read,private.store_sees_all(),v_can_read and private.store_can('clientes_editar'));
end;
$$;

create or replace function public.apply_store_customer_import(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_can_read boolean;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_importar'))
    or coalesce(public.store_billing_block(v_store),true) then raise exception 'customer import access required' using errcode='42501'; end if;
  v_can_read:=private.store_can('clientes_ler');
  return private.apply_store_customer_import_for_unit(v_store,v_actor,p_job_id,
    v_can_read,private.store_sees_all(),v_can_read and private.store_can('clientes_editar'));
end;
$$;

alter table private.store_api_idempotency
  drop constraint store_api_idempotency_operation_check,
  add constraint store_api_idempotency_operation_check check (operation in ('products.import','customers.import'));

create function private.import_store_api_batch(p_key_id uuid,p_operation text,p_idempotency_key text,p_rows jsonb,p_mode text,p_basis_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_store uuid;
  v_actor uuid;
  v_scope text;
  v_can_read boolean;
  v_job uuid;
  v_body bytea;
  v_request bytea;
  v_saved private.store_api_idempotency;
  v_reply jsonb;
  v_now timestamptz:=statement_timestamp();
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  v_scope:=case p_operation when 'products.import' then 'produtos:gravar' when 'customers.import' then 'clientes:gravar' end;
  if v_scope is null then raise exception 'invalid import operation' using errcode='22023'; end if;
  select created_by,'clientes:ler'=any(scopes) into v_actor,v_can_read
    from private.api_keys where id=p_key_id and revoked_at is null for update;
  if not found or v_actor is null then raise exception 'issuer unavailable' using errcode='42501'; end if;
  v_store:=private.store_api_read_unit(p_key_id,v_scope);
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{1,128}$'
    or p_mode is null or p_mode not in ('fill_missing','overwrite') or jsonb_typeof(p_rows) is distinct from 'array'
    or octet_length(p_rows::text)>262144 then raise exception 'invalid import request' using errcode='22023'; end if;
  if p_operation='customers.import' and p_basis_confirmed is distinct from true then
    raise exception 'store declaration required' using errcode='22023';
  end if;
  v_body:=extensions.digest(jsonb_build_array(p_mode,p_rows)::text,'sha256');
  v_request:=extensions.digest(p_idempotency_key,'sha256');

  insert into private.store_api_idempotency(store_id,key_id,operation,request_hash,body_hash,expires_at)
  values(v_store,p_key_id,p_operation,v_request,v_body,v_now+interval '24 hours')
  on conflict(store_id,key_id,operation,request_hash) do nothing;
  select * into v_saved from private.store_api_idempotency
    where store_id=v_store and key_id=p_key_id and operation=p_operation and request_hash=v_request for update;
  if v_saved.expires_at>v_now and v_saved.reply is not null then
    if v_saved.body_hash<>v_body then return '{"status":"conflict"}'::jsonb; end if;
    return jsonb_build_object('status','completed','replayed',true,'result',v_saved.reply);
  end if;

  if p_operation='customers.import' then
    v_job:=private.stage_store_customer_import(v_store,v_actor,p_rows,p_mode,'api',v_can_read,v_can_read,v_can_read);
    v_reply:=private.apply_store_customer_import_for_unit(v_store,v_actor,v_job,v_can_read,v_can_read,v_can_read);
  else
    perform pg_advisory_xact_lock(hashtextextended('product-import:'||v_store::text,0));
    v_job:=private.stage_store_product_import(v_store,v_actor,p_rows,p_mode,'api');
    v_reply:=private.apply_store_product_import_for_unit(v_store,v_actor,v_job);
  end if;
  v_reply:=v_reply||jsonb_build_object('import_id',v_job,'errors',coalesce((
    select jsonb_agg(jsonb_build_object('row',r.row_number,'codes',r.error_codes) order by r.row_number)
    from public.import_rows r where r.job_id=v_job and r.store_id=v_store and r.status='rejected'
  ),'[]'::jsonb));
  update private.store_api_idempotency set body_hash=v_body,expires_at=v_now+interval '24 hours',reply=v_reply
    where store_id=v_store and key_id=p_key_id and operation=p_operation and request_hash=v_request;
  return jsonb_build_object('status','completed','replayed',false,'result',v_reply);
end;
$$;

create or replace function public.import_store_api_products(p_key_id uuid,p_idempotency_key text,p_rows jsonb,p_mode text)
returns jsonb language sql security definer set search_path='' as $$
  select private.import_store_api_batch(p_key_id,'products.import',p_idempotency_key,p_rows,p_mode,null);
$$;

create function public.import_store_api_customers(p_key_id uuid,p_idempotency_key text,p_rows jsonb,p_mode text,p_basis_confirmed boolean)
returns jsonb language sql security definer set search_path='' as $$
  select private.import_store_api_batch(p_key_id,'customers.import',p_idempotency_key,p_rows,p_mode,p_basis_confirmed);
$$;

revoke all on function private.plan_store_customer_import_for_actor(uuid,jsonb,text,uuid,boolean,boolean),
  private.plan_store_customer_import_with_note_for_actor(uuid,jsonb,text,uuid,boolean,boolean,boolean),
  private.stage_store_customer_import(uuid,uuid,jsonb,text,text,boolean,boolean,boolean),
  private.apply_store_customer_import_for_unit(uuid,uuid,uuid,boolean,boolean,boolean),
  private.import_store_api_batch(uuid,text,text,jsonb,text,boolean),public.import_store_api_customers(uuid,text,jsonb,text,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.import_store_api_customers(uuid,text,jsonb,text,boolean) to service_role;
notify pgrst,'reload schema';
