CREATE OR REPLACE FUNCTION public.store_terms_publication_ready(p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select private.operator_can('admin')) and private.store_terms_release_ready(p_id);
$$;
