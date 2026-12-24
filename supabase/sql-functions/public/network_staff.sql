CREATE OR REPLACE FUNCTION public.network_staff(p_search text, p_store_id uuid, p_status text, p_offset integer) RETURNS TABLE(user_id uuid, email text, display_name text, status text, can_resend boolean, can_grant boolean, grants jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with units as materialized (
    select n.store_id, n.active, s.staff_sees_own_only
    from public.my_store_network() n join public.stores s on s.id = n.store_id
  ), scoped as (
    select m.user_id, n.store_id, m.staff_profile, m.staff_permissions, n.active, n.staff_sees_own_only
    from units n join public.user_memberships m on m.store_id = n.store_id and m.role = 'store_staff'
    union all
    select l.user_id, n.store_id, l.staff_profile, l.staff_permissions, n.active, n.staff_sees_own_only
    from units n join public.store_branch_access l on l.store_id = n.store_id and l.role = 'store_staff'
    join public.user_memberships m on m.user_id = l.user_id and m.role = 'store_staff' and m.store_id <> l.store_id
  ), people as (
    select m.user_id, u.email::text, m.display_name,
      case when m.network_staff_state = 'pending' or (m.active and u.email_confirmed_at is null and u.last_sign_in_at is null)
        then 'pending' when m.active then 'active' else 'inactive' end as status,
      ((m.active or coalesce(m.network_staff_state = 'pending', false)) and not u.is_sso_user
        and u.email is not null and u.email_confirmed_at is null and u.last_sign_in_at is null
        and exists (select 1 from units n where n.store_id = m.store_id and n.active)) as can_resend,
      (m.active or coalesce(m.network_staff_state in ('removed', 'pending'), false)) as can_grant
    from public.user_memberships m join auth.users u on u.id = m.user_id and u.deleted_at is null and not u.is_anonymous
    where not exists (select 1 from public.store_branch_access l where l.user_id = m.user_id and l.role = 'store_admin')
      and (p_search is null or strpos(lower(concat_ws(' ', m.display_name, u.email)), lower(left(btrim(p_search), 254))) > 0)
  )
  select p.user_id, p.email, p.display_name, p.status, p.can_resend, p.can_grant,
    jsonb_agg(jsonb_build_object('store_id', g.store_id, 'profile', g.staff_profile, 'permissions', g.staff_permissions,
      'active', g.active, 'staff_sees_own_only', g.staff_sees_own_only) order by g.store_id)
  from people p join scoped g on g.user_id = p.user_id
  where (p_status is null or p.status = p_status)
  group by p.user_id, p.email, p.display_name, p.status, p.can_resend, p.can_grant
  having p_store_id is null or bool_or(g.store_id = p_store_id)
  order by lower(coalesce(p.display_name, p.email)), p.user_id
  offset greatest(p_offset, 0) limit 21
$$;
