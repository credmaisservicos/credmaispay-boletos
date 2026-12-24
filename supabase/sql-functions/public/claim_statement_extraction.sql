CREATE OR REPLACE FUNCTION public.claim_statement_extraction(p_document_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_doc public.application_documents; v_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_doc from public.application_documents where id = p_document_id and active and document_type = 'bank_statement';
  if not found then return false; end if;
  insert into public.application_statement_runs as r (document_id, application_id, store_id)
  values (v_doc.id, v_doc.application_id, v_doc.store_id)
  on conflict (document_id) do update set status = 'processing', attempts = r.attempts + 1, started_at = now(), finished_at = null
    where r.attempts < 3 and (r.status = 'failed' or (r.status = 'processing' and r.started_at < now() - interval '10 minutes'))
  returning r.document_id into v_id;
  return v_id is not null;
end; $$;
