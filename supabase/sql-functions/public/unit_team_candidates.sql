CREATE OR REPLACE FUNCTION public.unit_team_candidates(p_store_id uuid) RETURNS TABLE(user_id uuid, email text, display_name text, units text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.assert_unit_admin(p_store_id);
  return query
  select m.user_id, u.email::text, m.display_name, string_agg(distinct s.name, ', ' order by s.name)
  from public.user_memberships m
  join auth.users u on u.id = m.user_id
  cross join lateral (
    select a.store_id from private.administered_units() a where a.store_id <> p_store_id) adm
  cross join lateral private.unit_staff_role(m.user_id, adm.store_id) r
  join public.stores s on s.id = adm.store_id
  where m.active and m.role in ('store_admin', 'store_staff') and m.user_id <> (select auth.uid())
    and r.role = 'store_staff'
    and not exists (select 1 from private.unit_staff_role(m.user_id, p_store_id))
  group by m.user_id, u.email, m.display_name
  order by 3, 2;
end;
$$;
