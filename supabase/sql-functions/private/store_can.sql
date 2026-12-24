CREATE OR REPLACE FUNCTION private.store_can(p_capability text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select private.staff_can(u.role, u.staff_profile, u.staff_permissions, s.staff_sees_own_only, p_capability)
    from private.active_unit() u join public.stores s on s.id = u.store_id), false)
$$;
