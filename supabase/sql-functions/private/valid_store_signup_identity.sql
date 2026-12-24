CREATE OR REPLACE FUNCTION private.valid_store_signup_identity(p_data jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  v_type text := coalesce(p_data ->> 'person_type', 'pj');
  v_cnpj text := nullif(upper(regexp_replace(coalesce(p_data ->> 'cnpj', ''), '[^0-9A-Za-z]', '', 'g')), '');
  v_owner text := nullif(regexp_replace(coalesce(p_data ->> 'owner_cpf', ''), '\D', '', 'g'), '');
  v_responsible text := nullif(regexp_replace(coalesce(p_data ->> 'responsible_cpf', ''), '\D', '', 'g'), '');
begin
  if v_type = 'pj' then
    return v_cnpj is not null and private.valid_cnpj(v_cnpj)
      and v_responsible is not null and private.valid_cpf(v_responsible);
  elsif v_type = 'pf' then
    return v_owner is not null and private.valid_cpf(v_owner)
      and (v_responsible is null or private.valid_cpf(v_responsible));
  end if;
  return false;
end; $$;
