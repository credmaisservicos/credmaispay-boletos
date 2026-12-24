CREATE OR REPLACE FUNCTION private.contract_identity_context(p_channel text, p_token text, p_challenge text DEFAULT NULL::text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
  select case
    when p_channel = 'portal' and p_token ~ '^[A-Za-z0-9_-]{43}$' and p_challenge ~ '^[A-Za-z0-9_-]{43}$'
      then encode(extensions.digest('portal:' || p_token || ':' || p_challenge, 'sha256'), 'hex')
    when p_channel = 'session' and p_token ~ '^[A-Za-z0-9_-]{43}$' and p_challenge is null
      then encode(extensions.digest('session:' || p_token, 'sha256'), 'hex')
  end;
$_$;
