-- Operator: people with branch access to one store (e-mail and the store they are using now).
create or replace function public.branch_links_for_store(p_store_id uuid)
returns table (user_id uuid, email text, role text, current_store text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
    select b.user_id, u.email::text, b.role, s.name
    from public.store_branch_access b join auth.users u on u.id = b.user_id
    left join public.user_memberships m on m.user_id = b.user_id left join public.stores s on s.id = m.store_id
    where b.store_id = p_store_id order by u.email;
end; $$;
revoke all on function public.branch_links_for_store(uuid) from public, anon;
grant execute on function public.branch_links_for_store(uuid) to authenticated;
