CREATE OR REPLACE FUNCTION private.current_store_terms_document(p_is_branch boolean) RETURNS SETOF public.store_terms_documents
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select d.* from public.store_terms_documents d
  where d.kind=case when p_is_branch then 'adesao_unidade' else 'credenciamento' end
    and d.effective_on<=(now() at time zone 'America/Sao_Paulo')::date
  order by d.effective_on desc,d.published_at desc,d.id desc limit 1;
$$;
