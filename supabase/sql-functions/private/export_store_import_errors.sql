CREATE OR REPLACE FUNCTION private.export_store_import_errors(p_job_id uuid) RETURNS TABLE(row_number integer, source_line integer, error_codes text[])
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job public.import_jobs; v_count integer;
begin
  if v_actor is null or v_store is null then raise exception 'store import access required' using errcode='42501'; end if;
  select j.* into v_job from public.import_jobs j where j.id=p_job_id and j.store_id=v_store and (
    j.kind='customers' and j.created_by=v_actor and (select private.store_can('clientes_importar'))
    or j.kind='products' and (select private.store_can('produtos_importar'))
  );
  if not found then raise exception 'import batch unavailable' using errcode='42501'; end if;

  perform 1 from public.import_rows r where r.job_id=v_job.id and r.store_id=v_store
    and r.created_at>statement_timestamp()-interval '720 hours' order by r.row_number for share;
  get diagnostics v_count=row_count;
  if v_count<>v_job.total_rows then raise exception 'import report expired' using errcode='P0D05'; end if;

  return query select r.row_number,coalesce(r.source_line,case when (r.fields->>'line') ~ '^[1-9][0-9]{0,6}$' then (r.fields->>'line')::integer
      when v_job.origin='json' then r.row_number end),r.error_codes
  from public.import_rows r where r.job_id=v_job.id and r.store_id=v_store and r.status='rejected' order by r.row_number;
  get diagnostics v_count=row_count;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'data.exported',jsonb_build_object('scope','loja/importacoes/erros','job_id',v_job.id,'kind',v_job.kind,'row_count',v_count));
end;
$_$;
