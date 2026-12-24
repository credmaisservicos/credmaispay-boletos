CREATE OR REPLACE FUNCTION private.store_sees_all() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.store_can('propostas_unidade')
$$;
