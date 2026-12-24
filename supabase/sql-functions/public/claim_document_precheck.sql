CREATE OR REPLACE FUNCTION public.claim_document_precheck(p_document_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_document public.application_documents;
  v_status text;
  v_existing public.document_ai_prechecks;
begin
  if v_store is null or not ((select private.store_can('propostas_ler'))
    and (select private.store_can('documentos_ler'))
    and ((select private.store_can('propostas_criar')) or (select private.store_can('propostas_complementar')))) then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_document from public.application_documents where id = p_document_id and store_id = v_store and active;
  if not found or not (select private.can_see_application(v_document.application_id)) then return 'not_allowed'; end if;
  select a.status into v_status from public.applications a where a.id = v_document.application_id;
  if v_status not in ('draft', 'submitted', 'in_review', 'needs_information') then return 'not_allowed'; end if;

  select * into v_existing from public.document_ai_prechecks where document_id = p_document_id for update;
  if found and v_existing.status in ('ok', 'attention') then return 'done'; end if;
  if found and v_existing.status = 'pending' and v_existing.created_at > now() - interval '3 minutes' then return 'busy'; end if;
  if (select count(*) from public.document_ai_prechecks c where c.store_id = v_store and c.created_at > now() - interval '1 hour') >= 40
    or (select count(*) from public.document_ai_prechecks c where c.store_id = v_store and c.created_at > now() - interval '1 day') >= 300 then
    return 'rate_limited';
  end if;

  insert into public.document_ai_prechecks (document_id, store_id, application_id, requested_by)
  values (p_document_id, v_store, v_document.application_id, (select auth.uid()))
  on conflict (document_id) do update
    set status = 'pending', legible = null, matches_form = null, summary = null, findings = '[]'::jsonb, model = null,
        requested_by = excluded.requested_by, created_at = now(), finished_at = null;
  return 'claimed';
end;
$$;
