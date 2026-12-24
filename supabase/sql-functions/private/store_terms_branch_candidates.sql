CREATE OR REPLACE FUNCTION private.store_terms_branch_candidates(p_id uuid) RETURNS TABLE(store_id uuid, representation_id uuid, source_sha256 text, source jsonb)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select s.store_id,s.representation_id,s.source_sha256,s.source
  from public.store_terms_publications p
  join private.store_terms_release_clearances c on c.publication_id=p.id
  join private.store_access_terms_identity identity on identity.publication_id=p.id
  join public.platform_settings settings on settings.singleton
    and c.creditor_cnpj=upper(regexp_replace(settings.beneficiary_cnpj,'[^0-9A-Za-z]','','g'))
    and identity.creditor_name=btrim(settings.beneficiary_legal_name)
  join lateral private.current_store_terms_document(true) d on d.version=p.version
  cross join lateral private.store_terms_source_rows(p.effective_on) s
  where p.id=p_id and p.published_at is not null and s.source->>'kind'='adesao_unidade'
    and not exists(select 1 from public.store_terms_offers o where o.store_id=s.store_id and o.document_id=d.id);
$$;
