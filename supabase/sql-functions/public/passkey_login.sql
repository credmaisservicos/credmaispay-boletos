CREATE OR REPLACE FUNCTION public.passkey_login(p_credential_id text, p_challenge text, p_counter bigint, p_token_hash text, p_user_agent text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_key public.customer_passkeys;
begin
  delete from public.webauthn_challenges where challenge = p_challenge and purpose = 'login' and expires_at > now();
  if not found then return 'expired'; end if;
  select * into v_key from public.customer_passkeys where credential_id = p_credential_id for update;
  if not found then return 'unknown'; end if;
  -- Counter must grow when the authenticator uses one (0 = authenticator without counter).
  if p_counter > 0 and p_counter <= v_key.counter then return 'replay'; end if;
  update public.customer_passkeys set counter = greatest(counter, p_counter), last_used_at = now() where id = v_key.id;
  insert into public.customer_sessions (cpf, token_hash, user_agent) values (v_key.cpf, p_token_hash, left(coalesce(p_user_agent, ''), 300));
  return 'ok';
end; $$;
