CREATE OR REPLACE FUNCTION public.store_team_is_centralized(p_store_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.stores s
    join private.store_network_admins n on n.store_id = coalesce(s.parent_store_id, s.id)
    join public.stores root on root.id = n.store_id and root.active and root.parent_store_id is null
    join public.user_memberships m on m.user_id = n.user_id and m.store_id = root.id and m.active and m.role = 'store_admin'
    where s.id = p_store_id and (select private.unit_role(s.id::text)) = 'store_admin'
  )
$$;
