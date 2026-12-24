CREATE OR REPLACE FUNCTION private.customer_session_recent_for_contract(p_token text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists(
    select 1 from public.customer_sessions s
    where s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex')
      and s.revoked_at is null and s.expires_at>now()
      and s.created_at>=now()-interval '15 minutes'
  );
$$;
