CREATE OR REPLACE FUNCTION private.owner_has_unit(p_user uuid, p_store uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.user_memberships m where m.user_id = p_user and m.store_id = p_store and m.role = 'store_admin' and m.active)
    or exists (select 1 from public.store_branch_access l join public.user_memberships m on m.user_id = l.user_id and m.active
      where l.user_id = p_user and l.store_id = p_store and l.role = 'store_admin' and l.store_id is distinct from m.store_id)
$$;
