-- The existing membership and unit links hold the grants. Inactive memberships keep first-time invitations
-- out of every existing access path until Supabase Auth confirms the recipient's e-mail and signs them in.
alter table public.user_memberships
  add column network_staff_state text check (network_staff_state in ('pending', 'pending_suspended', 'removed', 'removed_suspended')),
  add column network_invite_attempt_at timestamptz,
  add constraint network_staff_state_requires_inactive_staff
    check (network_staff_state is null or (role = 'store_staff' and not active));

create index if not exists user_memberships_by_store on public.user_memberships (store_id, user_id) where role = 'store_staff';
create index if not exists store_branch_access_by_store on public.store_branch_access (store_id, user_id) where role = 'store_staff';

create function private.staff_state_after_account_status(p_user_id uuid, p_state text, p_active boolean)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_state in ('removed', 'removed_suspended')
      then case when p_active then 'removed' else 'removed_suspended' end
    when p_state in ('pending', 'pending_suspended') then case
      when not p_active then 'pending_suspended'
      when not exists (select 1 from auth.users u where u.id = p_user_id
        and u.email_confirmed_at is not null and u.last_sign_in_at is not null) then 'pending'
    end
  end
$$;

create or replace function public.set_store_membership_active(p_user_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_member public.user_memberships; v_state text;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_active is null then raise exception 'active status required' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found or v_member.role = 'operator' then raise exception 'store membership not found' using errcode = 'P0002'; end if;
  v_state := private.staff_state_after_account_status(p_user_id, v_member.network_staff_state, p_active);
  update public.user_memberships set active = p_active and v_state is null, network_staff_state = v_state where user_id = p_user_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_member.store_id, (select auth.uid()), 'store.member_status_changed',
    jsonb_build_object('target_user_id', p_user_id, 'active', p_active and v_state is null, 'requested_active', p_active));
end;
$$;

create or replace function public.set_store_staff_active(p_user_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := private.current_store_id(); v_member public.user_memberships; v_state text;
begin
  perform private.assert_primary_unit_admin();
  if p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found or v_member.store_id is distinct from v_store or v_member.role <> 'store_staff' then
    raise exception 'staff member not found' using errcode = 'P0002';
  end if;
  v_state := private.staff_state_after_account_status(p_user_id, v_member.network_staff_state, coalesce(p_active, false));
  update public.user_memberships set active = coalesce(p_active, false) and v_state is null, network_staff_state = v_state where user_id = p_user_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.member_status_changed', jsonb_build_object(
    'target_user_id', p_user_id, 'active', coalesce(p_active, false) and v_state is null, 'by', 'store_admin'));
end;
$$;

create function private.assert_network_staff_grants(p_grants jsonb)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_root uuid := private.network_root_id();
begin
  if v_root is null then raise exception 'network administrator required' using errcode = '42501'; end if;
  if p_grants is null or jsonb_typeof(p_grants) <> 'array' then
    raise exception 'invalid unit grants' using errcode = '22023';
  end if;
  if jsonb_array_length(p_grants) = 0 or exists (
    select 1 from jsonb_to_recordset(p_grants) g(store_id uuid, profile text, permissions jsonb)
    where g.store_id is null or g.profile is null or g.profile not in ('gerente', 'vendedor', 'caixa')
      or not coalesce(private.valid_staff_permissions(g.permissions), false)
  ) or exists (
    select 1 from jsonb_to_recordset(p_grants) g(store_id uuid)
    group by g.store_id having count(*) > 1
  ) then raise exception 'invalid unit grants' using errcode = '22023'; end if;
  if exists (
    select g.store_id from jsonb_to_recordset(p_grants) g(store_id uuid)
    except select n.store_id from private.network_units() n
  ) then raise exception 'unit outside active network' using errcode = '42501'; end if;
  return v_root;
end;
$$;

create function private.network_staff_eligible(p_user_id uuid, p_root uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_root is not null and p_user_id is distinct from (select auth.uid()) and exists (
    select 1 from auth.users u
    left join public.user_memberships m on m.user_id = u.id
    where u.id = p_user_id and u.deleted_at is null and not u.is_anonymous
      and not exists (
        select 1 from public.store_branch_access l where l.user_id = u.id and l.role = 'store_admin'
      )
      and (
        (m.user_id is null and not u.is_sso_user and u.raw_app_meta_data->>'store_network_invite' = p_root::text
          and u.email_confirmed_at is null and u.last_sign_in_at is null)
        or (m.role = 'store_staff' and exists (
          select 1 from public.my_store_network() n
          where n.store_id = m.store_id or exists (
            select 1 from public.store_branch_access l where l.user_id = u.id and l.store_id = n.store_id and l.role = 'store_staff'
          )
        ))
      )
  )
$$;

create function public.prepare_network_staff(p_email text, p_name text, p_grants jsonb)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_root uuid := private.assert_network_staff_grants(p_grants);
begin
  if coalesce(length(btrim(p_name)), 0) not between 2 and 80 or coalesce(length(btrim(p_email)), 0) not between 3 and 254 then
    raise exception 'invalid name or email' using errcode = '22023';
  end if;
  -- A null result reveals neither the identity nor the existence of accounts outside this network.
  return (
    select u.id from auth.users u
    where u.email = lower(btrim(p_email)) and not u.is_sso_user
      and private.network_staff_eligible(u.id, v_root)
    limit 1
  );
end;
$$;

create function public.network_staff(p_search text, p_store_id uuid, p_status text, p_offset integer)
returns table (user_id uuid, email text, display_name text, status text, can_resend boolean, can_grant boolean, grants jsonb)
language sql stable security definer set search_path = '' as $$
  with units as materialized (
    select n.store_id, n.active, s.staff_sees_own_only
    from public.my_store_network() n join public.stores s on s.id = n.store_id
  ), scoped as (
    select m.user_id, n.store_id, m.staff_profile, m.staff_permissions, n.active, n.staff_sees_own_only
    from units n join public.user_memberships m on m.store_id = n.store_id and m.role = 'store_staff'
    union all
    select l.user_id, n.store_id, l.staff_profile, l.staff_permissions, n.active, n.staff_sees_own_only
    from units n join public.store_branch_access l on l.store_id = n.store_id and l.role = 'store_staff'
    join public.user_memberships m on m.user_id = l.user_id and m.role = 'store_staff' and m.store_id <> l.store_id
  ), people as (
    select m.user_id, u.email::text, m.display_name,
      case when m.network_staff_state = 'pending' or (m.active and u.email_confirmed_at is null and u.last_sign_in_at is null)
        then 'pending' when m.active then 'active' else 'inactive' end as status,
      ((m.active or coalesce(m.network_staff_state = 'pending', false)) and not u.is_sso_user
        and u.email is not null and u.email_confirmed_at is null and u.last_sign_in_at is null
        and exists (select 1 from units n where n.store_id = m.store_id and n.active)) as can_resend,
      (m.active or coalesce(m.network_staff_state in ('removed', 'pending'), false)) as can_grant
    from public.user_memberships m join auth.users u on u.id = m.user_id and u.deleted_at is null and not u.is_anonymous
    where not exists (select 1 from public.store_branch_access l where l.user_id = m.user_id and l.role = 'store_admin')
      and (p_search is null or strpos(lower(concat_ws(' ', m.display_name, u.email)), lower(left(btrim(p_search), 254))) > 0)
  )
  select p.user_id, p.email, p.display_name, p.status, p.can_resend, p.can_grant,
    jsonb_agg(jsonb_build_object('store_id', g.store_id, 'profile', g.staff_profile, 'permissions', g.staff_permissions,
      'active', g.active, 'staff_sees_own_only', g.staff_sees_own_only) order by g.store_id)
  from people p join scoped g on g.user_id = p.user_id
  where (p_status is null or p.status = p_status)
  group by p.user_id, p.email, p.display_name, p.status, p.can_resend, p.can_grant
  having p_store_id is null or bool_or(g.store_id = p_store_id)
  order by lower(coalesce(p.display_name, p.email)), p.user_id
  offset greatest(p_offset, 0) limit 21
$$;

create function public.save_network_staff(p_user_id uuid, p_grants jsonb, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_root uuid := private.assert_network_staff_grants(p_grants);
  v_member public.user_memberships;
  v_grant record;
  v_old record;
  v_before jsonb;
  v_after jsonb;
  v_state text;
  v_first uuid;
begin
  if p_user_id is null or (p_name is not null and length(btrim(p_name)) not between 2 and 80) then
    raise exception 'invalid member selection' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('network-staff:' || p_user_id::text, 0));
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not private.network_staff_eligible(p_user_id, v_root) then
    raise exception 'member does not belong to network' using errcode = '42501';
  end if;
  if (v_member.user_id is not null and not v_member.active
      and not coalesce(v_member.network_staff_state in ('removed', 'pending'), false))
    or (p_name is null and (v_member.user_id is null or v_member.network_staff_state = 'removed')) then
    raise exception 'grant no longer available' using errcode = 'P0002';
  end if;

  v_first := v_member.store_id;
  v_state := v_member.network_staff_state;
  if v_member.user_id is null or v_state = 'removed' then
    if exists (select 1 from public.store_branch_access l where l.user_id = p_user_id) then
      raise exception 'account must be reviewed before reactivation' using errcode = '42501';
    end if;
    select g.store_id into v_first from jsonb_to_recordset(p_grants) g(store_id uuid)
    order by (g.store_id = v_root) desc, g.store_id limit 1;
    select case when u.raw_app_meta_data->>'store_network_invite' = v_root::text
      and (u.email_confirmed_at is null or u.last_sign_in_at is null) then 'pending' end into v_state
    from auth.users u where u.id = p_user_id;
  end if;

  for v_grant in select * from jsonb_to_recordset(p_grants) g(store_id uuid, profile text, permissions jsonb) loop
    select * into v_old from private.unit_staff_role(p_user_id, v_grant.store_id);
    if p_name is null and not found then raise exception 'grant no longer available' using errcode = 'P0002'; end if;
    v_before := case when v_old.role is not null then jsonb_build_object('profile', v_old.staff_profile,
      'permissions', v_old.staff_permissions, 'active', v_member.active, 'state', v_member.network_staff_state) end;
    v_grant.permissions := coalesce(v_old.staff_permissions, '{}'::jsonb) || v_grant.permissions;

    if v_grant.store_id = v_first then
      insert into public.user_memberships (user_id, store_id, role, staff_profile, staff_permissions, display_name, active, network_staff_state)
      values (p_user_id, v_first, 'store_staff', v_grant.profile, v_grant.permissions, btrim(p_name),
        coalesce(v_member.active, true) and v_state is null, v_state)
      on conflict (user_id) do update set store_id = excluded.store_id, staff_profile = excluded.staff_profile,
        staff_permissions = excluded.staff_permissions,
        active = case when user_memberships.network_staff_state = 'removed' then v_state is null else user_memberships.active end,
        network_staff_state = v_state,
        network_invite_attempt_at = case when user_memberships.network_staff_state = 'removed' then null else user_memberships.network_invite_attempt_at end
      where user_memberships.user_id = v_member.user_id and user_memberships.role = 'store_staff';
      if not found then raise exception 'member changed concurrently' using errcode = '40001'; end if;
    else
      insert into public.store_branch_access (user_id, store_id, role, staff_profile, staff_permissions, created_by)
      values (p_user_id, v_grant.store_id, 'store_staff', v_grant.profile, v_grant.permissions, (select auth.uid()))
      on conflict (user_id, store_id) do update set staff_profile = excluded.staff_profile, staff_permissions = excluded.staff_permissions
      where store_branch_access.role = 'store_staff'
        and (store_branch_access.staff_profile, store_branch_access.staff_permissions)
          is distinct from (excluded.staff_profile, excluded.staff_permissions);
    end if;
    v_after := jsonb_build_object('profile', v_grant.profile, 'permissions', v_grant.permissions,
      'active', (v_member.user_id is null or v_member.active or coalesce(v_member.network_staff_state = 'removed', false)) and v_state is null,
      'state', v_state);
    if v_before is distinct from v_after then
      insert into public.audit_events (store_id, actor_id, event_type, details)
      values (v_grant.store_id, (select auth.uid()), 'store.network_staff_saved',
        jsonb_build_object('target_user_id', p_user_id, 'before', v_before, 'after', v_after));
    end if;
  end loop;
end;
$$;

create function public.claim_network_staff_invite(p_user_id uuid, p_resend boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not private.network_staff_eligible(p_user_id, private.network_root_id()) then return null; end if;
  update public.user_memberships m set network_invite_attempt_at = clock_timestamp()
  from auth.users u
  where m.user_id = p_user_id and m.user_id = u.id and m.role = 'store_staff' and not u.is_sso_user
    and u.email is not null and u.email_confirmed_at is null and u.last_sign_in_at is null
    and (m.network_staff_state = 'pending' or m.active)
    and exists (select 1 from private.network_units() n where n.store_id = m.store_id)
    and (m.network_invite_attempt_at is null or (p_resend and m.network_invite_attempt_at < clock_timestamp() - interval '1 minute'))
  returning u.email into v_email;
  if found then
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (private.network_root_id(), (select auth.uid()), 'store.network_staff_invite_requested',
      jsonb_build_object('target_user_id', p_user_id, 'resend', p_resend));
  end if;
  return v_email;
end;
$$;

create function public.remove_network_staff(p_user_id uuid, p_store_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_root uuid := private.network_root_id();
  v_member public.user_memberships;
  v_next public.store_branch_access;
  v_remove uuid[];
begin
  if v_root is null then raise exception 'network administrator required' using errcode = '42501'; end if;
  select array_agg(n.store_id) into v_remove from public.my_store_network() n
  where p_store_id is null or n.store_id = p_store_id;
  if v_remove is null then raise exception 'unit outside network' using errcode = '42501'; end if;

  perform pg_advisory_xact_lock(hashtextextended('network-staff:' || p_user_id::text, 0));
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found or not private.network_staff_eligible(p_user_id, v_root) then return; end if;
  if v_member.store_id = any(v_remove) and coalesce(v_member.network_staff_state not in ('removed', 'removed_suspended'), true) then
    select l.* into v_next from public.store_branch_access l join public.stores s on s.id = l.store_id
    where l.user_id = p_user_id and l.role = 'store_staff' and l.store_id <> all(v_remove)
    order by s.active desc, l.created_at, l.store_id limit 1;
    if v_next.store_id is not null then
      update public.user_memberships set store_id = v_next.store_id, staff_profile = v_next.staff_profile,
        staff_permissions = v_next.staff_permissions where user_id = p_user_id;
      delete from public.store_branch_access where user_id = p_user_id and store_id = v_next.store_id;
    else
      update public.user_memberships set active = false,
        network_staff_state = case when not v_member.active and v_member.network_staff_state is distinct from 'pending'
          then 'removed_suspended' else 'removed' end
      where user_id = p_user_id;
    end if;
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_member.store_id, (select auth.uid()), 'store.network_staff_removed',
      jsonb_build_object('target_user_id', p_user_id, 'before', jsonb_build_object(
        'profile', v_member.staff_profile, 'permissions', v_member.staff_permissions, 'active', v_member.active,
        'state', v_member.network_staff_state), 'after', null, 'default_unit', v_next.store_id));
  end if;
  with removed as (
    delete from public.store_branch_access l
    where l.user_id = p_user_id and l.store_id = any(v_remove) and l.role = 'store_staff'
    returning l.*
  )
  insert into public.audit_events (store_id, actor_id, event_type, details)
  select r.store_id, (select auth.uid()), 'store.network_staff_removed',
    jsonb_build_object('target_user_id', p_user_id, 'before', jsonb_build_object(
      'profile', r.staff_profile, 'permissions', r.staff_permissions, 'active', v_member.active,
      'state', v_member.network_staff_state), 'after', null)
  from removed r where r.store_id <> v_member.store_id;
end;
$$;

create function private.accept_network_staff_invite()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  update public.user_memberships m set active = true, network_staff_state = null
  where m.user_id = new.id and m.role = 'store_staff' and m.network_staff_state = 'pending'
  returning m.store_id into v_store;
  if found then
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_store, new.id, 'store.network_staff_invite_accepted', jsonb_build_object('target_user_id', new.id));
  end if;
  return new;
end;
$$;
create trigger accept_network_staff_invite after update of email_confirmed_at, last_sign_in_at on auth.users
for each row when (
  new.email_confirmed_at is not null and new.last_sign_in_at is not null
  and (old.email_confirmed_at is null or old.last_sign_in_at is null)
  and new.raw_app_meta_data ? 'store_network_invite'
) execute function private.accept_network_staff_invite();

revoke all on function private.assert_network_staff_grants(jsonb), private.network_staff_eligible(uuid, uuid),
  private.staff_state_after_account_status(uuid, text, boolean), private.accept_network_staff_invite()
  from public, anon, authenticated;
revoke all on function public.prepare_network_staff(text, text, jsonb), public.network_staff(text, uuid, text, integer),
  public.save_network_staff(uuid, jsonb, text), public.claim_network_staff_invite(uuid, boolean), public.remove_network_staff(uuid, uuid)
  from public, anon;
grant execute on function public.prepare_network_staff(text, text, jsonb), public.network_staff(text, uuid, text, integer),
  public.save_network_staff(uuid, jsonb, text), public.claim_network_staff_invite(uuid, boolean), public.remove_network_staff(uuid, uuid)
  to authenticated;
