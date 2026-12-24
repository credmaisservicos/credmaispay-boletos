CREATE OR REPLACE FUNCTION private.apply_store_customer_import_for_unit(p_store uuid, p_actor uuid, p_job_id uuid, p_can_read boolean, p_sees_all boolean, p_can_note boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
