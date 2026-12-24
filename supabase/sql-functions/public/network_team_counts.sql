CREATE OR REPLACE FUNCTION public.network_team_counts() RETURNS TABLE(store_id uuid, active bigint, pending bigint, inactive bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with units as materialized (select n.store_id from public.my_store_network() n), scoped as (
    select n.store_id, m.user_id from units n join public.user_memberships m on m.store_id = n.store_id and m.role = 'store_staff'
    union
    select n.store_id, l.user_id from units n join public.store_branch_access l on l.store_id = n.store_id and l.role = 'store_staff'
    join public.user_memberships m on m.user_id = l.user_id and m.role = 'store_staff'
  ), people as (
    select g.store_id, case when m.network_staff_state = 'pending' or (m.active and u.email_confirmed_at is null and u.last_sign_in_at is null)
      then 'pending' when m.active then 'active' else 'inactive' end as status
    from scoped g join public.user_memberships m on m.user_id = g.user_id
    join auth.users u on u.id = m.user_id and u.deleted_at is null and not u.is_anonymous
    where not exists (select 1 from public.store_branch_access l where l.user_id = m.user_id and l.role = 'store_admin')
  )
  select n.store_id, count(*) filter (where p.status = 'active'), count(*) filter (where p.status = 'pending'),
    count(*) filter (where p.status = 'inactive')
  from units n left join people p on p.store_id = n.store_id group by n.store_id
$$;
