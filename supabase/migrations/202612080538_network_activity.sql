-- What people did in each store of the network, for its administrator. Only who, what and when: the event details and
-- the opening of private documents never leave the store. Read-only addition, compatible with the previous image.
create function public.network_activity(p_store uuid, p_user uuid default null, p_offset integer default 0)
returns table (id uuid, event_type text, created_at timestamptz, actor_name text, protocol text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_store is null or not exists (select 1 from private.network_units() n where n.store_id = p_store) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  return query
  select e.id, e.event_type, e.created_at,
    case when e.actor_id is null then null
      -- Operators of CredMaisPay are never named to a store.
      when m.role in ('operator', 'operator_function') or m.user_id is null then 'CredMaisPay'
      else coalesce(nullif(m.display_name, ''), u.email::text, 'Pessoa da equipe') end,
    a.protocol::text
  from public.audit_events e
  left join public.user_memberships m on m.user_id = e.actor_id
  left join auth.users u on u.id = e.actor_id
  left join public.applications a on a.id = e.application_id and a.store_id = e.store_id
  where e.store_id = p_store and (p_user is null or e.actor_id = p_user)
    and e.event_type not in ('payout.disputed', 'store.onboarding_idle', 'bureau.pdf_downloaded', 'contract.identity_evidence_opened')
    and e.event_type not like '%accessed' and e.event_type not like 'settings.%'
  order by e.created_at desc, e.id desc
  offset greatest(p_offset, 0) limit 31;
end;
$$;
revoke all on function public.network_activity(uuid, uuid, integer) from public, anon;
grant execute on function public.network_activity(uuid, uuid, integer) to authenticated;
