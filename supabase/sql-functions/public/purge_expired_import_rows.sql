CREATE OR REPLACE FUNCTION public.purge_expired_import_rows(p_limit integer DEFAULT 5000) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_deleted integer;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_limit is null or p_limit not between 1 and 5000 then raise exception 'invalid import purge limit' using errcode='22023'; end if;
  with expired as (
    select r.job_id,r.row_number from public.import_rows r where r.created_at<=now()-interval '720 hours'
    order by r.created_at,r.job_id,r.row_number limit p_limit for update skip locked
  )
  delete from public.import_rows r using expired where r.job_id=expired.job_id and r.row_number=expired.row_number;
  get diagnostics v_deleted=row_count;
  return v_deleted;
end;
$$;
