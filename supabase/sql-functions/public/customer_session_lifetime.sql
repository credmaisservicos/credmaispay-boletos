CREATE OR REPLACE FUNCTION public.customer_session_lifetime(p_token_hash text, p_remember boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.customer_sessions
  set remembered = coalesce(p_remember, false),
      expires_at = created_at + case when coalesce(p_remember, false) then interval '30 days' else interval '12 hours' end
  where token_hash = coalesce(p_token_hash, '') and revoked_at is null and created_at > now() - interval '5 minutes';
end; $$;
