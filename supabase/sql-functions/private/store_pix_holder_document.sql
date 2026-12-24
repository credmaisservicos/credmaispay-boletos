CREATE OR REPLACE FUNCTION private.store_pix_holder_document(p_store public.stores) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case when p_store.person_type='pf' then regexp_replace(p_store.owner_cpf,'[^0-9]','','g')
    when p_store.person_type='pj' then upper(regexp_replace(p_store.cnpj,'[^0-9A-Za-z]','','g')) end;
$$;
