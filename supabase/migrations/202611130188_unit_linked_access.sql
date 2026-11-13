-- Team screen of an extra unit: people who reach the unit through store_branch_access (their first unit is another one)
-- never appear in user_memberships for it. This lists them for the administrator of the unit of the request (or an operator).
-- Read only (permissions included, so the team shows what each person can do here); changing those links stays an operator action (grant_branch_access / revoke_branch_access).
create function public.unit_linked_access(p_store_id uuid)
returns table (user_id uuid, email text, role text, staff_profile text, staff_permissions jsonb, display_name text, active boolean, linked_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not ((select private.is_operator())
    or ((select private.is_store_admin()) and p_store_id = (select private.current_store_id()))) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  return query
  select l.user_id, u.email::text, l.role, l.staff_profile, l.staff_permissions, m.display_name, m.active, l.created_at, u.last_sign_in_at
  from public.store_branch_access l
  join public.user_memberships m on m.user_id = l.user_id and m.role in ('store_admin', 'store_staff')
  join auth.users u on u.id = l.user_id
  where l.store_id = p_store_id and m.store_id is distinct from p_store_id
  order by l.created_at;
end;
$$;
revoke all on function public.unit_linked_access(uuid) from public, anon;
grant execute on function public.unit_linked_access(uuid) to authenticated;
