CREATE OR REPLACE FUNCTION public.remove_network_staff(p_user_id uuid, p_store_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.remove_network_staff(p_user_id,p_store_id);
end;
$$;
