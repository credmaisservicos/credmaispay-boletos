CREATE OR REPLACE FUNCTION public.prepare_network_staff(p_email text, p_name text, p_grants jsonb) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  return private.prepare_network_staff(p_email,p_name,p_grants);
end;
$$;
