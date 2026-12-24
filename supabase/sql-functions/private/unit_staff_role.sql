CREATE OR REPLACE FUNCTION private.unit_staff_role(p_user uuid, p_store uuid) RETURNS TABLE(role text, staff_profile text, staff_permissions jsonb, is_first boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select m.role, m.staff_profile, m.staff_permissions, true from public.user_memberships m
  where m.user_id = p_user and m.store_id = p_store and m.role in ('store_admin', 'store_staff')
  union all
  select l.role, l.staff_profile, l.staff_permissions, false from public.store_branch_access l
  join public.user_memberships m on m.user_id = l.user_id and m.role in ('store_admin', 'store_staff')
  where l.user_id = p_user and l.store_id = p_store and m.store_id is distinct from p_store
  limit 1
$$;
