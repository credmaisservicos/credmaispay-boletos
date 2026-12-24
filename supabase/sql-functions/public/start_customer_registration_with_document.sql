CREATE OR REPLACE FUNCTION public.start_customer_registration_with_document(p_id uuid, p_slug text, p_email text, p_full_name text, p_phone text, p_cnpj text, p_code_hash text, p_cpf text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_result text;
begin
  if p_full_name is not null then
    if (p_cpf is null) = (p_cnpj is null) then return 'invalid_document'; end if;
    if p_cpf is not null and (p_cpf !~ '^[0-9]{11}$' or not private.valid_cpf(p_cpf)) then return 'invalid_cpf'; end if;
    if p_cnpj is not null and (p_cnpj !~ '^[0-9A-Z]{12}[0-9]{2}$' or not private.valid_cnpj(p_cnpj)) then return 'invalid_cnpj'; end if;
  end if;
  v_result := public.start_customer_registration(p_id, p_slug, p_email, p_full_name, p_phone, p_cnpj, p_code_hash);
  if v_result = 'send' and p_full_name is not null and p_cpf is not null then
    update private.customer_registration_challenges set cpf = p_cpf where id = p_id;
  end if;
  return v_result;
end $_$;
