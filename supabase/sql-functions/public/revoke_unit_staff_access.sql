CREATE OR REPLACE FUNCTION public.revoke_unit_staff_access(p_user_id uuid, p_store_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  return private.revoke_unit_staff_access(p_user_id,p_store_id);
end;
$$;
