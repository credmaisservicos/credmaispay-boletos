alter policy import_jobs_unit_read on public.import_jobs using (
  store_id=(select private.current_store_id()) and (
    kind='customers' and (select private.store_can('clientes_importar'))
      and (created_by=(select auth.uid()) or ((select private.store_sees_all()) and (select private.store_can('clientes_ler'))))
    or kind='products' and (select private.store_can('produtos_importar'))
  )
);

create function private.plan_store_customer_import(p_store uuid,p_fields jsonb,p_mode text)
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

  if v_customer.archived_at is not null or v_customer.full_name='Titular anonimizado' or not (select private.store_can('clientes_ler'))
    or not ((select private.store_sees_all()) or v_customer.created_by=(select auth.uid())
      or exists(select 1 from public.applications a where a.customer_id=v_customer.id and a.store_id=p_store and a.created_by=(select auth.uid()))) then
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

create function public.preview_store_customer_import(p_rows jsonb,p_basis_confirmed boolean,p_mode text default 'fill_missing')
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job uuid;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_importar')) or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'customer import access required' using errcode='42501';
  end if;
  if p_basis_confirmed is distinct from true then raise exception 'store declaration required' using errcode='22023'; end if;
  if p_mode is null or p_mode not in ('fill_missing','overwrite') or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid customer import input' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) x where jsonb_typeof(x)<>'object' or octet_length(x::text)>65536) then
    raise exception 'invalid customer import batch' using errcode='22023';
  end if;
  insert into public.import_jobs(store_id,kind,origin,mode,total_rows,created_by,legal_basis_code,legal_basis_confirmed_at)
  values(v_store,'customers','spreadsheet',p_mode,jsonb_array_length(p_rows),v_actor,'declared_by_store',now()) returning id into v_job;

  with planned as materialized (
    select x.fields,x.row_number,private.plan_store_customer_import(v_store,x.fields,p_mode) as plan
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

create function public.apply_store_customer_import(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job public.import_jobs;
  v_created integer; v_updated integer; v_skipped integer; v_rows integer; v_cpf text; v_result jsonb;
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
      and private.plan_store_customer_import(v_store,r.fields,v_job.mode) is distinct from r.normalized_fields) then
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

  update public.import_rows set status=case when proposed_action='skip' then 'skipped' else 'applied' end where job_id=v_job.id and status='staged';
  update public.import_jobs set status='completed',created_rows=v_created,updated_rows=v_updated,skipped_rows=v_skipped where id=v_job.id;
  v_result:=jsonb_build_object('created',v_created,'updated',v_updated,'skipped',v_skipped,'rejected',v_job.rejected_rows);
  insert into public.audit_events(store_id,actor_id,event_type,details) values(v_store,v_actor,'import.customers_applied',
    v_result||jsonb_build_object('job_id',v_job.id,'mode',v_job.mode,'origin',v_job.origin));
  return v_result;
end;
$$;

revoke all on function private.plan_store_customer_import(uuid,jsonb,text),public.preview_store_customer_import(jsonb,boolean,text),
  public.apply_store_customer_import(uuid) from public,anon,authenticated,service_role;
grant execute on function public.preview_store_customer_import(jsonb,boolean,text),public.apply_store_customer_import(uuid) to authenticated;
