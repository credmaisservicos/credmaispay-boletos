CREATE OR REPLACE FUNCTION public.store_feature_enabled(p_key text, p_store uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_store is not null and p_store is not distinct from (select private.current_store_id())
    and private.feature_enabled(p_key);
$$;
