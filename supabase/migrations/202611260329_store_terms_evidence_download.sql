create function public.store_terms_evidence_for_pdf(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_acceptance public.store_terms_acceptances;
begin
  select * into v_acceptance from public.store_terms_acceptances e where e.id=p_id and (
    (select private.operator_can('admin')) or (e.store_id=(select private.current_store_id()) and (select private.is_store_admin()))
  );
  if not found then return null; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_acceptance.store_id,(select auth.uid()),'store.terms_pdf_accessed',jsonb_build_object('acceptance_id',v_acceptance.id));
  return jsonb_build_object('document_version',v_acceptance.document_version,'document_sha256',v_acceptance.document_sha256,
    'rendered_body',v_acceptance.rendered_body,'rendered_sha256',v_acceptance.rendered_sha256,
    'commercial_annex',v_acceptance.commercial_annex,'commercial_annex_sha256',v_acceptance.commercial_annex_sha256,
    'accepted_at',v_acceptance.accepted_at,'representative_name',v_acceptance.representative_name,
    'representative_cpf_masked',v_acceptance.representative_cpf_masked,'representative_role',v_acceptance.representative_role,
    'authority_declaration',v_acceptance.authority_declaration,'ip',host(v_acceptance.ip),'aal',v_acceptance.aal);
end;
$$;
revoke all on function public.store_terms_evidence_for_pdf(uuid) from public,anon,authenticated,service_role;
grant execute on function public.store_terms_evidence_for_pdf(uuid) to authenticated;
