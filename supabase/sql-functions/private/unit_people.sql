CREATE OR REPLACE FUNCTION private.unit_people(p_store uuid, p_roles text[]) RETURNS TABLE(user_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select m.user_id from public.user_memberships m
  where m.store_id = p_store and m.active and m.role = any(p_roles)
  union
  select b.user_id from public.store_branch_access b
  join public.user_memberships m on m.user_id = b.user_id and m.active and m.role in ('store_admin', 'store_staff')
  where b.store_id = p_store and b.role = any(p_roles)
$$;
