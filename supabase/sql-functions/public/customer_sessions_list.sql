CREATE OR REPLACE FUNCTION public.customer_sessions_list(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token); v_hash text := encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'user_agent', left(s.user_agent, 200), 'created_at', s.created_at, 'last_seen_at', s.last_seen_at,
      'expires_at', s.expires_at, 'remembered', s.remembered, 'current', s.token_hash = v_hash) order by s.created_at desc)
    from public.customer_sessions s where s.cpf = v_cpf and s.revoked_at is null and s.expires_at > now()), '[]'::jsonb);
end; $$;
