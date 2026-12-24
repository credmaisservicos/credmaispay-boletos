CREATE OR REPLACE FUNCTION public.customer_passkey_begin(p_token text, p_challenge text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  delete from public.webauthn_challenges where expires_at < now();
  insert into public.webauthn_challenges (challenge, purpose, cpf) values (p_challenge, 'register', v_cpf);
  return jsonb_build_object('cpf', v_cpf, 'name', (select c.full_name from public.customers c where c.cpf = v_cpf order by c.created_at desc limit 1),
    'existing', coalesce((select jsonb_agg(credential_id) from public.customer_passkeys where cpf = v_cpf), '[]'::jsonb));
end; $$;
