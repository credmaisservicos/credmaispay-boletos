CREATE OR REPLACE FUNCTION private.store_pix_protected_terms(p_store_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists(
    select 1 from public.stores s where (s.id=p_store_id or s.parent_store_id=p_store_id) and s.active
      and (exists(select 1 from public.store_terms_pilot p where p.store_id=s.id and p.enabled)
        or exists(select 1 from public.store_terms_acceptances a where a.store_id=s.id))
  );
$$;
