CREATE OR REPLACE FUNCTION public.current_unit() RETURNS TABLE(store_id uuid, role text, staff_profile text, staff_permissions jsonb, units integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select u.store_id, u.role, u.staff_profile, u.staff_permissions,
    (select count(*)::integer from private.account_store_units(null))
  from public.user_memberships m
  left join private.active_unit() u on true
  where m.user_id = (select auth.uid()) and m.active and m.role in ('store_admin', 'store_staff')
$$;
