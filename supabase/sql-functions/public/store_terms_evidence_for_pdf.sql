CREATE OR REPLACE FUNCTION public.store_terms_evidence_for_pdf(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_acceptance public.store_terms_acceptances; v_copy private.store_terms_pdf_copies;
begin
  select * into v_acceptance from public.store_terms_acceptances e where e.id=p_id and (
    (select private.operator_can('admin')) or (e.store_id=(select private.current_store_id()) and (select private.is_store_admin()))
  );
  if not found then return null; end if;
  select * into v_copy from private.store_terms_pdf_copies where acceptance_id=p_id;
  if found and v_copy.pdf_bytes is null then return jsonb_build_object('pdf_pending',true); end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_acceptance.store_id,(select auth.uid()),'store.terms_pdf_accessed',jsonb_build_object('acceptance_id',v_acceptance.id));
  if v_copy.pdf_bytes is not null then
    return jsonb_build_object('pdf_base64',encode(v_copy.pdf_bytes,'base64'),'pdf_sha256',v_copy.pdf_sha256);
  end if;
  return private.store_terms_pdf_evidence(v_acceptance);
end;
$$;
