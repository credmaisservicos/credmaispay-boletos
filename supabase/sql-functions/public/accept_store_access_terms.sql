CREATE OR REPLACE FUNCTION public.accept_store_access_terms(p_document_id uuid, p_rendered_sha256 text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_term record; v_aal text:=coalesce((select auth.jwt()->>'aal'),'aal1');
begin
  select * into v_term from private.current_store_access_terms();
  if not found or v_term.document_id is distinct from p_document_id or v_term.body is null or btrim(v_term.body)=''
    or v_term.body ~ '\{\{|\}\}' or p_rendered_sha256 is distinct from encode(extensions.digest(v_term.body,'sha256'),'hex') then
    raise exception 'access terms changed or unavailable' using errcode='42501';
  end if;
  if not v_term.required then return true; end if;
  insert into private.store_access_terms_acceptances(user_id,document_id,store_id,role_label,rendered_body,aal)
  values((select auth.uid()),v_term.document_id,v_term.store_id,v_term.role_label,v_term.body,v_aal) on conflict do nothing;
  if found then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_term.store_id,(select auth.uid()),'store.access_terms_accepted',jsonb_build_object(
      'document_id',v_term.document_id,'version',v_term.version,'rendered_sha256',p_rendered_sha256,'aal',v_aal));
  end if;
  return true;
end;
$$;
