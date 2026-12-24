CREATE OR REPLACE FUNCTION public.branch_links_for_store(p_store_id uuid) RETURNS TABLE(user_id uuid, email text, role text, current_store text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
    select b.user_id, u.email::text, b.role, s.name
    from public.store_branch_access b join auth.users u on u.id = b.user_id
    left join public.user_memberships m on m.user_id = b.user_id left join public.stores s on s.id = m.store_id
    where b.store_id = p_store_id order by u.email;
end; $$;
