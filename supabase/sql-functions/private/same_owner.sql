CREATE OR REPLACE FUNCTION private.same_owner(p_store uuid, p_other uuid, p_owner uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (p_owner is not null and private.owner_has_unit(p_owner, p_other))
    or exists (
      select 1 from (
        select m.user_id from public.user_memberships m where m.store_id = p_store and m.role = 'store_admin' and m.active
        union
        select l.user_id from public.store_branch_access l where l.store_id = p_store and l.role = 'store_admin') u
      where private.owner_has_unit(u.user_id, p_other))
$$;
