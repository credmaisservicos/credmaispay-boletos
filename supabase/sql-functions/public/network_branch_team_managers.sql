CREATE OR REPLACE FUNCTION public.network_branch_team_managers(p_store_id uuid DEFAULT NULL::uuid) RETURNS TABLE(store_id uuid, user_id uuid, name text, delegated boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with units as materialized (
    select s.id from private.network_units() n join public.stores s on s.id=n.store_id
    where s.parent_store_id=(select private.network_root_id()) and (p_store_id is null or s.id=p_store_id)
  ), candidates as (
    select s.id as unit_id,m.user_id from units s join public.user_memberships m on m.store_id=s.id and m.role='store_admin'
    union
    select s.id,l.user_id from units s join public.store_branch_access l on l.store_id=s.id and l.role='store_admin'
  )
  select c.unit_id,c.user_id,coalesce(nullif(m.display_name,''),u.email::text,'Responsável'),d.user_id is not null
  from candidates c join public.user_memberships m on m.user_id=c.user_id and m.active
  join auth.users u on u.id=c.user_id and u.deleted_at is null and not u.is_anonymous
  left join private.branch_team_delegations d on d.store_id=c.unit_id and d.user_id=c.user_id and d.granted_by=(select auth.uid())
    and d.matrix_id=(select private.network_root_id())
  where c.user_id is distinct from (select auth.uid())
    and (select r.role from private.unit_staff_role(c.user_id,c.unit_id) r)='store_admin'
  order by c.unit_id,lower(coalesce(m.display_name,u.email::text)),c.user_id;
$$;
