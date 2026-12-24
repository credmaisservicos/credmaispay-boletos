CREATE OR REPLACE FUNCTION public.grant_unit_staff_access(p_user_id uuid, p_store_id uuid, p_profile text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  return private.grant_unit_staff_access(p_user_id,p_store_id,p_profile);
end;
$$;
