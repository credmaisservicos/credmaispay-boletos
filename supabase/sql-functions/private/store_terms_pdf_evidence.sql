CREATE OR REPLACE FUNCTION private.store_terms_pdf_evidence(a public.store_terms_acceptances) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select jsonb_build_object('document_version',a.document_version,'document_sha256',a.document_sha256,
    'rendered_body',a.rendered_body,'rendered_sha256',a.rendered_sha256,
    'commercial_annex',a.commercial_annex,'commercial_annex_sha256',a.commercial_annex_sha256,
    'accepted_at',a.accepted_at,'representative_name',a.representative_name,'representative_cpf_masked',a.representative_cpf_masked,
    'representative_role',a.representative_role,'authority_declaration',a.authority_declaration,'ip',host(a.ip),'aal',a.aal);
$$;
