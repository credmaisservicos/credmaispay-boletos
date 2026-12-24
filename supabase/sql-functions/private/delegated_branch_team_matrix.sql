CREATE OR REPLACE FUNCTION private.delegated_branch_team_matrix() RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select d.matrix_id from private.branch_team_delegations d
  join public.stores s on s.id=d.store_id and s.active and s.parent_store_id=d.matrix_id
  join public.stores root on root.id=d.matrix_id and root.active and root.parent_store_id is null
  join private.store_network_admins n on n.store_id=d.matrix_id and n.user_id=d.granted_by
  join public.user_memberships m on m.user_id=n.user_id and m.store_id=n.store_id and m.active and m.role='store_admin'
  where d.user_id=(select auth.uid()) and d.store_id=(select private.current_store_id())
    and (select private.unit_role(d.store_id::text))='store_admin';
$$;
