CREATE OR REPLACE FUNCTION public.flag_document(p_document_id uuid, p_issue text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_document public.application_documents;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_document from public.application_documents where id = p_document_id;
  if not found then raise exception 'document not found' using errcode = '22023'; end if;
  if p_issue is null or trim(p_issue) = '' then
    delete from public.document_reviews where document_id = p_document_id;
  else
    if length(trim(p_issue)) not between 3 and 300 then raise exception 'invalid issue' using errcode = '22023'; end if;
    insert into public.document_reviews (document_id, store_id, application_id, issue, flagged_by)
    values (p_document_id, v_document.store_id, v_document.application_id, trim(p_issue), (select auth.uid()))
    on conflict (document_id) do update set issue = excluded.issue, flagged_by = excluded.flagged_by, flagged_at = now();
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_document.store_id, v_document.application_id, (select auth.uid()), 'document.flagged', jsonb_build_object('document_id', p_document_id, 'cleared', p_issue is null or trim(p_issue) = ''));
end; $$;
