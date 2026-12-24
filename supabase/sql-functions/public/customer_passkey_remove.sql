CREATE OR REPLACE FUNCTION public.customer_passkey_remove(p_token text, p_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  delete from public.customer_passkeys where id = p_id and cpf = v_cpf;
  return case when found then 'ok' else 'not_found' end;
end; $$;
