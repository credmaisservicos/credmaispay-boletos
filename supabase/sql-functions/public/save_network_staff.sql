CREATE OR REPLACE FUNCTION public.save_network_staff(p_user_id uuid, p_grants jsonb, p_name text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.save_network_staff(p_user_id,p_grants,p_name);
end;
$$;
