CREATE OR REPLACE FUNCTION public.passkey_login_challenge(p_challenge text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.webauthn_challenges where expires_at < now();
  insert into public.webauthn_challenges (challenge, purpose) values (p_challenge, 'login');
end; $$;
