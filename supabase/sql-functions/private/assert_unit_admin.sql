CREATE OR REPLACE FUNCTION private.assert_unit_admin(p_store uuid) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_store is null or p_store is distinct from (select private.current_store_id())
    or (select private.unit_role(p_store::text)) is distinct from 'store_admin' then
    raise exception 'store admin access required' using errcode = '42501';
  end if;
end; $$;
