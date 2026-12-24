CREATE OR REPLACE FUNCTION public.export_store_import_errors(p_job_id uuid) RETURNS TABLE(row_number integer, source_line integer, error_codes text[])
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_job public.import_jobs; v_count integer;
begin
  if exists(select 1 from public.import_jobs j where j.id=p_job_id and j.parent_job_id is not null) then
    raise exception 'import batch unavailable' using errcode='42501';
  end if;
  if not exists(select 1 from public.import_jobs j where j.id=p_job_id and j.total_rows>500) then
    return query select e.* from private.export_store_import_errors(p_job_id) e;
    return;
  end if;
  v_job:=private.owned_bulk_import(p_job_id,false);
  if v_job.prepared_at is null or v_job.created_at<=statement_timestamp()-interval '720 hours' then
    raise exception 'import report unavailable' using errcode='P0D05';
  end if;
  return query select j.batch_offset+r.row_number,
    coalesce(r.source_line,case when (r.fields->>'line') ~ '^[1-9][0-9]{0,6}$' then (r.fields->>'line')::integer
      when v_job.origin='json' then j.batch_offset+r.row_number end),r.error_codes
    from public.import_rows r join public.import_jobs j on j.id=r.job_id
    where j.parent_job_id=v_job.id and r.status='rejected' and r.created_at>statement_timestamp()-interval '720 hours'
    order by j.batch_offset+r.row_number;
  get diagnostics v_count=row_count;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_job.store_id,v_job.created_by,'data.exported',jsonb_build_object(
      'scope','loja/importacoes/erros','job_id',v_job.id,'kind',v_job.kind,'row_count',v_count));
end;
$_$;
