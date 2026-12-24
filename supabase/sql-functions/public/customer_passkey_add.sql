CREATE OR REPLACE FUNCTION public.customer_passkey_add(p_token text, p_challenge text, p_credential_id text, p_public_key text, p_counter bigint, p_transports text[], p_device text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  delete from public.webauthn_challenges where challenge = p_challenge and purpose = 'register' and cpf = v_cpf and expires_at > now();
  if not found then return 'expired'; end if;
  if (select count(*) from public.customer_passkeys where cpf = v_cpf) >= 5 then return 'too_many'; end if;
  insert into public.customer_passkeys (cpf, credential_id, public_key, counter, transports, device_name)
  values (v_cpf, p_credential_id, p_public_key, coalesce(p_counter, 0), coalesce(p_transports, '{}'), nullif(left(trim(coalesce(p_device, '')), 120), ''));
  return 'ok';
exception when unique_violation then return 'exists';
end; $$;
