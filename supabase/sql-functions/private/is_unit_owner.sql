CREATE OR REPLACE FUNCTION private.is_unit_owner(p_user uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.user_memberships m
    where m.user_id = p_user and m.active and m.role in ('store_admin', 'store_staff')
      and (m.role = 'store_admin' or exists (select 1 from public.store_branch_access l where l.user_id = m.user_id and l.role = 'store_admin' and l.store_id is distinct from m.store_id)))
$$;
