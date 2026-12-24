CREATE OR REPLACE FUNCTION private.owned_bulk_import(p_job_id uuid, p_lock boolean DEFAULT true) RETURNS public.import_jobs
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_job public.import_jobs;
begin
  if p_lock then
    perform 1 from public.import_jobs j where j.id=p_job_id and j.store_id=(select private.current_store_id())
      and j.created_by=(select auth.uid()) for update;
  end if;
  select j.* into v_job from public.import_jobs j where j.id=p_job_id and j.parent_job_id is null
    and j.origin in ('spreadsheet','json') and j.total_rows>500 and j.store_id=(select private.current_store_id())
    and j.created_by=(select auth.uid());
  if not found then raise exception 'store import unavailable' using errcode='42501'; end if;
  perform private.bulk_import_access(v_job.kind,p_lock);
  return v_job;
end;
$$;
