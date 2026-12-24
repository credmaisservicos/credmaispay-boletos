CREATE OR REPLACE FUNCTION private.person_document(p_type text, p_cnpj text, p_cpf text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case
    when p_type = 'pf' and p_cpf is not null then 'CPF ' || regexp_replace(p_cpf, '(\d{3})(\d{3})(\d{3})(\d{2})', '\1.\2.\3-\4')
    when p_cnpj is not null then 'CNPJ ' || regexp_replace(p_cnpj, '([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})', '\1.\2.\3/\4-\5')
    else 'documento não informado' end
$$;
