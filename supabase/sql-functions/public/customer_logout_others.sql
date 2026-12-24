CREATE OR REPLACE FUNCTION public.customer_logout_others(p_token text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token); v_hash text := encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex'); v_count integer;
begin
  if v_cpf is null then return 0; end if;
  update public.customer_sessions set revoked_at = now() where cpf = v_cpf and revoked_at is null and token_hash <> v_hash;
  get diagnostics v_count = row_count;
  return v_count;
end; $$;
