CREATE OR REPLACE FUNCTION public.audit_document_access(p_document_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_document public.application_documents;
begin
  select * into v_document from public.application_documents where id=p_document_id
    and ((select private.operator_can_read_credit_documents()) or (store_id=(select private.current_store_id())
      and (select private.store_can('documentos_ler')) and (select private.can_see_application(application_id))));
  if not found then raise exception 'document access denied' using errcode='42501'; end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_document.store_id,v_document.application_id,(select auth.uid()),'document.accessed',
    jsonb_build_object('document_id',v_document.id,'document_type',v_document.document_type));
end $$;
