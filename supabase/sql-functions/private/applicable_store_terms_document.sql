CREATE OR REPLACE FUNCTION private.applicable_store_terms_document(p_store uuid, p_is_branch boolean) RETURNS SETOF public.store_terms_documents
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select d.*
  from public.store_terms_documents d
  where d.kind=case when p_is_branch then 'adesao_unidade' else 'credenciamento' end
    and d.effective_on<=(now() at time zone 'America/Sao_Paulo')::date
    and not exists (
      select 1 from public.store_terms_offers o join private.store_terms_notice_deliveries n on n.offer_id=o.id
      where o.store_id=p_store and o.document_id=d.id
        and not coalesce(n.status='accepted' and (n.accepted_at at time zone 'America/Sao_Paulo')::date<=n.deadline,false)
    )
  order by d.effective_on desc,d.published_at desc,d.id desc limit 1;
$$;
