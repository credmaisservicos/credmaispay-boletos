CREATE OR REPLACE FUNCTION public.operator_cpf_principal(p_cpf text) RETURNS bigint
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;
  if p_cpf is null or p_cpf !~ '^[0-9]{11}$' or not private.valid_cpf(p_cpf) then
    raise exception 'invalid CPF' using errcode = '22023';
  end if;
  return private.open_principal_for_cpf(p_cpf, null);
end;
$_$;
