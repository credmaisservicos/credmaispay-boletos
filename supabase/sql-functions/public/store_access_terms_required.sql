CREATE OR REPLACE FUNCTION public.store_access_terms_required() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select t.required from private.current_store_access_terms() t),false);
$$;
