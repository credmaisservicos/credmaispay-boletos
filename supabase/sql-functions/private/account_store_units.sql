CREATE OR REPLACE FUNCTION private.account_store_units(p_store_id uuid) RETURNS TABLE(store_id uuid, role text, staff_profile text, staff_permissions jsonb, is_first boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with me as (
    select m.* from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.role in ('store_admin', 'store_staff')
      and (select private.mfa_satisfied())
  ), access as (
    select m.store_id, m.role, m.staff_profile, m.staff_permissions, true as is_first, 0 as priority
    from me m where m.store_id is not null and (p_store_id is null or m.store_id = p_store_id)
    union all
    select n.store_id, 'store_admin', null, '{}'::jsonb, false, 1
    from private.network_units() n where p_store_id is null or n.store_id = p_store_id
    union all
    select l.store_id, l.role, l.staff_profile, l.staff_permissions, false, 2
    from me m join public.store_branch_access l on l.user_id = m.user_id
    where l.store_id is distinct from m.store_id and (p_store_id is null or l.store_id = p_store_id)
  )
  select distinct on (a.store_id) a.store_id, a.role, a.staff_profile, a.staff_permissions, a.is_first
  from access a order by a.store_id, a.priority
$$;
