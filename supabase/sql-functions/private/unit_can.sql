CREATE OR REPLACE FUNCTION private.unit_can(p_store text, p_capability text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select coalesce((select private.staff_can(u.role, u.staff_profile, u.staff_permissions, s.staff_sees_own_only, p_capability)
    from public.stores s cross join lateral private.account_store_units(s.id) u
    where s.active and s.id = case when p_store ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then p_store::uuid end), false)
$_$;
