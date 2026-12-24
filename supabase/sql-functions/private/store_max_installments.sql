CREATE OR REPLACE FUNCTION private.store_max_installments(p_store_id uuid) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(
    (select (s.max_installments_by_segment ->> st.segment)::integer from public.stores st where st.id = p_store_id and st.segment is not null),
    s.max_installments)
  from public.platform_settings s where s.singleton
$$;
