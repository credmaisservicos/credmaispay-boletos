CREATE OR REPLACE FUNCTION private.apply_confirmed_bulk_import_batch(p_job public.import_jobs, p_batch uuid) RETURNS public.import_jobs
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_can_read boolean; v_job public.import_jobs; v_result jsonb; v_reason text;
  v_context_keys text[]:=array['request.headers','request.jwt.claims','request.jwt.claim','request.jwt.claim.sub','request.jwt.claim.role'];
  v_previous_context text[]:='{}';
  v_key text;
begin
  foreach v_key in array v_context_keys loop
    v_previous_context:=array_append(v_previous_context,current_setting(v_key,true));
    perform set_config(v_key,'',true);
  end loop;
  if p_job.queued_at is not null and p_job.confirmation_aal is not null
    and exists(select 1 from auth.users u where u.id=p_job.created_by and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())) then
    perform set_config('request.headers',jsonb_build_object('x-active-store',p_job.store_id)::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',p_job.created_by,'aal',p_job.confirmation_aal)::text,true);
  end if;

  -- Expected stale/permission failures roll back this batch with every write from the apply routine.
  begin
    if private.bulk_import_access(p_job.kind) is distinct from p_job.store_id then
      raise exception 'store import unit no longer available' using errcode='42501';
    end if;
    if p_job.kind='customers' then
      v_can_read:=private.store_can('clientes_ler');
      v_result:=private.apply_store_customer_import_for_unit(p_job.store_id,p_job.created_by,p_batch,
        v_can_read,private.store_sees_all(),v_can_read and private.store_can('clientes_editar'));
    else
      v_result:=private.apply_store_product_import_for_unit(p_job.store_id,p_job.created_by,p_batch);
    end if;
  exception
    when insufficient_privilege then v_reason:='access_revoked';
    when sqlstate 'P0D05' or sqlstate 'P0D04' or unique_violation then v_reason:='preview_stale';
  end;
  if v_reason is null then
    update public.import_jobs j set
      status=case when exists(select 1 from public.import_jobs b where b.parent_job_id=p_job.id and b.status='staged')
        then 'running' else 'completed' end,
      created_rows=j.created_rows+(v_result->>'created')::integer,
      updated_rows=j.updated_rows+(v_result->>'updated')::integer,
      skipped_rows=j.skipped_rows+(v_result->>'skipped')::integer
      where j.id=p_job.id returning j.* into v_job;
  else
    update public.import_jobs j set status='failed',error_code=v_reason where j.id=p_job.id returning j.* into v_job;
  end if;
  for v_index in 1..cardinality(v_context_keys) loop
    perform set_config(v_context_keys[v_index],coalesce(v_previous_context[v_index],''),true);
  end loop;
  return v_job;
end;
$$;
