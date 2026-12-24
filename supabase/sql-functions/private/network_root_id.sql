CREATE OR REPLACE FUNCTION private.network_root_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select n.store_id from private.store_network_admins n
  join public.user_memberships m on m.user_id = n.user_id and m.store_id = n.store_id
    and m.active and m.role = 'store_admin'
  join public.stores s on s.id = n.store_id and s.active and s.parent_store_id is null
  where n.user_id = (select auth.uid()) and (select private.mfa_satisfied())
$$;
