-- Daily staff administration by the head office: block and unblock an account, ask for a new password, sign out.
-- Only additions: the previous image keeps working with this schema.

-- Set only when the network administrator blocked the account, so they can undo their own block and never one made
-- by CredMaisPay or by the unit. Any other statement that writes "active" clears it.
alter table public.user_memberships add column network_blocked_at timestamptz,
  add constraint network_block_requires_inactive_staff check (network_blocked_at is null or (role = 'store_staff' and not active));

create function private.clear_network_block()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.network_blocked_at is not distinct from old.network_blocked_at then new.network_blocked_at := null; end if;
  return new;
end;
$$;
create trigger clear_network_block before update of active, role, store_id on public.user_memberships
for each row when (old.network_blocked_at is not null) execute function private.clear_network_block();

-- Blocking and signing out act on the whole account, so they are refused for people who also work outside the network.
create function private.works_outside_network(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select m.store_id from public.user_memberships m where m.user_id = p_user_id
    union select l.store_id from public.store_branch_access l where l.user_id = p_user_id
    except select n.store_id from public.my_store_network() n
  )
$$;

-- Active administrator of a branch of this network (never the head office itself nor the caller).
create function private.is_network_branch_manager(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.network_branch_team_managers(null) g where g.user_id = p_user_id)
$$;

-- "ok", "outside" (also works elsewhere: remove the units instead) or "unavailable" (removed, or blocked by someone else).
create function public.set_network_staff_active(p_user_id uuid, p_active boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare v_root uuid := private.network_root_id(); v_member public.user_memberships; v_state text;
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode = '42501'; end if;
  if v_root is null then raise exception 'network administrator required' using errcode = '42501'; end if;
  if p_user_id is null or p_active is null then raise exception 'invalid member selection' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('network-staff:' || p_user_id::text, 0));
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found or not private.network_staff_eligible(p_user_id, v_root) then
    raise exception 'member does not belong to network' using errcode = '42501';
  end if;
  if private.works_outside_network(p_user_id) then return 'outside'; end if;
  if p_active then
    if v_member.network_blocked_at is null then return case when v_member.active then 'ok' else 'unavailable' end; end if;
  elsif not v_member.active and v_member.network_staff_state is distinct from 'pending' then
    return case when v_member.network_blocked_at is not null then 'ok' else 'unavailable' end;
  end if;

  v_state := private.staff_state_after_account_status(p_user_id, v_member.network_staff_state, p_active);
  update public.user_memberships set active = p_active and v_state is null, network_staff_state = v_state,
    network_blocked_at = case when p_active then null else clock_timestamp() end
  where user_id = p_user_id;
  if not p_active then delete from auth.sessions where user_id = p_user_id; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_member.store_id, (select auth.uid()), 'store.member_status_changed', jsonb_build_object(
    'target_user_id', p_user_id, 'active', p_active and v_state is null, 'requested_active', p_active, 'by', 'network_admin'));
  return 'ok';
end;
$$;

-- E-mail that receives the link for a new password, at most once a minute per person; null when it cannot be sent.
-- The administrator never sees or chooses the password, and the second factor of the person stays as it is.
create function public.claim_network_password_reset(p_user_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_root uuid := private.network_root_id(); v_email text;
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode = '42501'; end if;
  if v_root is null then raise exception 'network administrator required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('network-password:' || p_user_id::text, 0));
  select u.email::text into v_email
  from public.user_memberships m join auth.users u on u.id = m.user_id
  where m.user_id = p_user_id and m.active and not u.is_sso_user and u.email_confirmed_at is not null
    and (private.network_staff_eligible(p_user_id, v_root) or private.is_network_branch_manager(p_user_id));
  if v_email is null or exists (
    select 1 from public.security_events e where e.event_type = 'password.reset_requested'
      and e.target_user_id = p_user_id and e.created_at > clock_timestamp() - interval '1 minute'
  ) then return null; end if;
  -- Recorded in the head office: the first unit of the person may be a store of another company.
  insert into public.security_events (created_at, actor_id, event_type, store_id, target_user_id, details)
  values (clock_timestamp(), (select auth.uid()), 'password.reset_requested', v_root, p_user_id, '{"by": "network_admin"}'::jsonb);
  return v_email;
end;
$$;

-- Signs a person out of every device. "ok" or "outside".
create function public.end_network_staff_sessions(p_user_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_root uuid := private.network_root_id(); v_store uuid; v_count integer;
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode = '42501'; end if;
  if v_root is null or not (private.network_staff_eligible(p_user_id, v_root) or private.is_network_branch_manager(p_user_id)) then
    raise exception 'member does not belong to network' using errcode = '42501';
  end if;
  if private.works_outside_network(p_user_id) then return 'outside'; end if;
  select m.store_id into v_store from public.user_memberships m where m.user_id = p_user_id;
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics v_count = row_count;
  insert into public.security_events (actor_id, event_type, store_id, target_user_id, details)
  values ((select auth.uid()), 'sessions.ended', v_store, p_user_id, jsonb_build_object('sessions', v_count, 'by', 'network_admin'));
  return 'ok';
end;
$$;

-- What the screen may offer for each listed person. Only people of the caller's network come back.
create function public.network_staff_controls(p_users uuid[])
returns table (user_id uuid, last_sign_in_at timestamptz, blocked_here boolean, works_outside boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.last_sign_in_at, m.network_blocked_at is not null, private.works_outside_network(m.user_id)
  from public.user_memberships m join auth.users u on u.id = m.user_id
  where m.user_id = any(p_users[1:100]) and private.network_staff_eligible(m.user_id, private.network_root_id())
$$;

-- People of each unit by situation, with the same rules as network_staff.
create function public.network_team_counts()
returns table (store_id uuid, active bigint, pending bigint, inactive bigint)
language sql stable security definer set search_path = '' as $$
  with units as materialized (select n.store_id from public.my_store_network() n), scoped as (
    select n.store_id, m.user_id from units n join public.user_memberships m on m.store_id = n.store_id and m.role = 'store_staff'
    union
    select n.store_id, l.user_id from units n join public.store_branch_access l on l.store_id = n.store_id and l.role = 'store_staff'
    join public.user_memberships m on m.user_id = l.user_id and m.role = 'store_staff'
  ), people as (
    select g.store_id, case when m.network_staff_state = 'pending' or (m.active and u.email_confirmed_at is null and u.last_sign_in_at is null)
      then 'pending' when m.active then 'active' else 'inactive' end as status
    from scoped g join public.user_memberships m on m.user_id = g.user_id
    join auth.users u on u.id = m.user_id and u.deleted_at is null and not u.is_anonymous
    where not exists (select 1 from public.store_branch_access l where l.user_id = m.user_id and l.role = 'store_admin')
  )
  select n.store_id, count(*) filter (where p.status = 'active'), count(*) filter (where p.status = 'pending'),
    count(*) filter (where p.status = 'inactive')
  from units n left join people p on p.store_id = n.store_id group by n.store_id
$$;

revoke all on function private.clear_network_block(), private.works_outside_network(uuid), private.is_network_branch_manager(uuid)
  from public, anon, authenticated;
revoke all on function public.set_network_staff_active(uuid, boolean), public.claim_network_password_reset(uuid),
  public.end_network_staff_sessions(uuid), public.network_staff_controls(uuid[]), public.network_team_counts() from public, anon;
grant execute on function public.set_network_staff_active(uuid, boolean), public.claim_network_password_reset(uuid),
  public.end_network_staff_sessions(uuid), public.network_staff_controls(uuid[]), public.network_team_counts() to authenticated;
