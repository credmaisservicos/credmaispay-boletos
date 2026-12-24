CREATE OR REPLACE FUNCTION public.start_store_bulk_import(p_job_id uuid, p_kind text, p_origin text, p_mode text, p_total_rows integer, p_basis_confirmed boolean) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_job public.import_jobs;
begin
  if p_job_id is null or p_kind is null or p_kind not in ('customers','products')
    or p_origin is null or p_origin not in ('spreadsheet','json')
    or p_mode is null or p_mode not in ('fill_missing','overwrite')
    or p_total_rows is null or p_total_rows not between 501 and 20000
    or (p_kind='customers' and p_basis_confirmed is distinct from true) then
    raise exception 'invalid large store import' using errcode='22023';
  end if;
  v_store:=private.bulk_import_access(p_kind);
  insert into public.import_jobs(id,store_id,kind,origin,mode,total_rows,created_by,legal_basis_code,legal_basis_confirmed_at)
  values(p_job_id,v_store,p_kind,p_origin,p_mode,p_total_rows,(select auth.uid()),
    case when p_kind='customers' then 'declared_by_store' end,case when p_kind='customers' then now() end)
  on conflict(id) do nothing;
  v_job:=private.owned_bulk_import(p_job_id);
  if (v_job.kind,v_job.origin,v_job.mode,v_job.total_rows) is distinct from (p_kind,p_origin,p_mode,p_total_rows) then
    raise exception 'upload settings changed' using errcode='22023';
  end if;
  return p_job_id;
end;
$$;
