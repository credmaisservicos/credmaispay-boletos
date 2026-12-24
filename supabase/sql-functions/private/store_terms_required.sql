CREATE OR REPLACE FUNCTION private.store_terms_required(p_store uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.store_terms_pilot p join public.stores s on s.id=p.store_id and s.active
    cross join lateral private.applicable_store_terms_document(s.id,s.parent_store_id is not null) d
    where p.store_id=p_store and p.enabled and not exists (
      select 1 from public.store_terms_acceptances a where a.store_id=s.id and a.document_id=d.id
    )
  );
$$;
