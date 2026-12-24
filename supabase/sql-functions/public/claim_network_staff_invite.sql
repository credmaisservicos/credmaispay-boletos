CREATE OR REPLACE FUNCTION public.claim_network_staff_invite(p_user_id uuid, p_resend boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  return private.claim_network_staff_invite(p_user_id,p_resend);
end;
$$;
