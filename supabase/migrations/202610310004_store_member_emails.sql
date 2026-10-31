-- Operator-only lookup of member e-mails for one store, replacing the admin-key listUsers
-- scan on every store detail view. The admin key stays reserved for invites and the cron worker.

create function public.store_member_emails(p_store_id uuid)
returns table (user_id uuid, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;

  return query
  select membership.user_id, users.email::text
  from public.user_memberships as membership
  join auth.users as users on users.id = membership.user_id
  where membership.store_id = p_store_id;
end;
$$;

revoke all on function public.store_member_emails(uuid) from public, anon;
grant execute on function public.store_member_emails(uuid) to authenticated;
