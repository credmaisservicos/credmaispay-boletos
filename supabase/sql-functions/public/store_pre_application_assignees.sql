CREATE OR REPLACE FUNCTION public.store_pre_application_assignees() RETURNS TABLE(user_id uuid, display_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select m.user_id, coalesce(nullif(m.display_name, ''), nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email::text)
  from private.active_unit() a join public.stores s on s.id = a.store_id
  join public.user_memberships m on m.active and m.role in ('store_admin', 'store_staff')
  join auth.users u on u.id = m.user_id
  left join public.store_branch_access l on l.user_id = m.user_id and l.store_id = s.id
  where (select private.store_can('propostas_ler')) and (select private.store_can('propostas_atribuir'))
    and (select private.store_can('propostas_unidade'))
    and case when m.store_id = s.id then private.staff_can(m.role, m.staff_profile, m.staff_permissions, s.staff_sees_own_only, 'propostas_ler')
      else private.staff_can(l.role, l.staff_profile, l.staff_permissions, s.staff_sees_own_only, 'propostas_ler') end
  order by 2, m.user_id
$$;
