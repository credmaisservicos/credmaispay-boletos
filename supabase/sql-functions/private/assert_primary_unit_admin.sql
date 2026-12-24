CREATE OR REPLACE FUNCTION private.assert_primary_unit_admin() RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or public.store_team_is_centralized(v_store) or not exists (
    select 1 from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.store_id = v_store and m.role = 'store_admin' and m.active
  ) then
    raise exception 'primary store admin access required' using errcode = '42501';
  end if;
end;
$$;
