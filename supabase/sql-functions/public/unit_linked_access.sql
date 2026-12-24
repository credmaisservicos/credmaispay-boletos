CREATE OR REPLACE FUNCTION public.unit_linked_access(p_store_id uuid) RETURNS TABLE(user_id uuid, email text, role text, staff_profile text, staff_permissions jsonb, display_name text, active boolean, linked_at timestamp with time zone, last_sign_in_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
