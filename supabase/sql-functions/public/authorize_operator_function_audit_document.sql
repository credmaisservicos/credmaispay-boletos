CREATE OR REPLACE FUNCTION public.authorize_operator_function_audit_document(p_document_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_document public.application_documents;
begin
  if not private.operator_function_can('credit_document_read') then raise exception 'audit access required' using errcode='42501'; end if;
  select * into v_document from public.application_documents where id=p_document_id and active and document_type<>'prescription' and storage_removed_at is null;
  if not found then return null; end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_document.store_id,v_document.application_id,(select auth.uid()),'document.accessed',
    jsonb_build_object('document_id',v_document.id,'document_type',v_document.document_type));
  return v_document.object_path;
end $$;
