CREATE OR REPLACE FUNCTION private.stage_store_customer_import(p_store uuid, p_actor uuid, p_rows jsonb, p_mode text, p_origin text, p_can_read boolean, p_sees_all boolean, p_can_note boolean) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
