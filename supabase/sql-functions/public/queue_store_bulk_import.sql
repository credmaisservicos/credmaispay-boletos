CREATE OR REPLACE FUNCTION public.queue_store_bulk_import(p_job_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_job public.import_jobs:=private.owned_bulk_import(p_job_id);
begin
  if v_job.queued_at is not null then return; end if;
  if v_job.status<>'staged' or v_job.prepared_at is null or v_job.rejected_rows=v_job.total_rows then
    raise exception 'review the import before confirming' using errcode='22023';
  end if;
  if v_job.created_at<=statement_timestamp()-interval '720 hours' then
    raise exception 'import preview expired' using errcode='P0D05';
  end if;
  update public.import_jobs set queued_at=now(),status='running',
    confirmation_aal=case when (select auth.jwt()->>'aal')='aal2' then 'aal2' else 'aal1' end
    where id=v_job.id;
end;
$$;
