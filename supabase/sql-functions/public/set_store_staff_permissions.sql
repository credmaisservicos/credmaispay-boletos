CREATE OR REPLACE FUNCTION public.set_store_staff_permissions(p_user_id uuid, p_permissions jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.set_store_staff_permissions(p_user_id,p_permissions);
end;
$$;
