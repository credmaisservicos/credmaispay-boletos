CREATE OR REPLACE FUNCTION private.open_principal_for_cpf(p_cpf text, p_exclude_application uuid) RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select private.open_financed_principal(p_cpf,null,p_exclude_application);
$$;
