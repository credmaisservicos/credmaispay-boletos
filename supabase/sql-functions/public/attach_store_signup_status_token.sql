CREATE OR REPLACE FUNCTION public.attach_store_signup_status_token(p_request_id uuid, p_token_hash text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  update public.store_signup_requests set status_token_hash = p_token_hash
  where id = p_request_id and status_token_hash is null and submitted_at > now() - interval '10 minutes';
  if not found then raise exception 'request not available' using errcode = '22023'; end if;
end; $_$;
