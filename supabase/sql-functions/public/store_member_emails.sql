CREATE OR REPLACE FUNCTION public.store_member_emails(p_store_id uuid) RETURNS TABLE(user_id uuid, email text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not ((select private.is_operator())
    or ((select private.is_store_admin()) and p_store_id = (select private.current_store_id()))) then
    raise exception 'access denied' using errcode = '42501';
  end if;

  return query
  select membership.user_id, users.email::text
  from public.user_memberships as membership
  join auth.users as users on users.id = membership.user_id
  where membership.store_id = p_store_id
    or (membership.active and exists (select 1 from public.store_branch_access b where b.user_id = membership.user_id and b.store_id = p_store_id));
end;
$$;
