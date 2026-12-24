CREATE OR REPLACE FUNCTION public.my_max_installments() RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.store_max_installments((select private.current_store_id()))
$$;
