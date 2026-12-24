CREATE OR REPLACE FUNCTION public.store_member_access(p_store_id uuid) RETURNS TABLE(user_id uuid, email text, invited_at timestamp with time zone, last_sign_in_at timestamp with time zone)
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
  select m.user_id, u.email::text, u.invited_at, u.last_sign_in_at
  from public.user_memberships as m
  join auth.users as u on u.id = m.user_id
  where m.store_id = p_store_id
    or (m.active and exists (select 1 from public.store_branch_access b where b.user_id = m.user_id and b.store_id = p_store_id));
end;
$$;
