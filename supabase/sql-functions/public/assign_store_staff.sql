CREATE OR REPLACE FUNCTION public.assign_store_staff(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.assign_store_staff(p_user_id);
end;
$$;
