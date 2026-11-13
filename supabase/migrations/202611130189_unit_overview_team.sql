-- Consolidated view of the units an account administers, and team access per unit managed by the unit's administrator.
--
-- Nothing here widens a table policy: both features are SECURITY DEFINER functions that re-check, on every call, that
-- the caller administers the unit (first unit in user_memberships, extra units in store_branch_access), with MFA and an
-- active store. user_memberships.active is global to the person and is never touched here.
--
-- Rollback: drop the six functions and the two helpers/indexes below; no data or existing object is changed.

-- ---------------------------------------------------------------------------------------------
-- Indexes for the period filters (sales had none by date; completed payouts by completion date).
create index if not exists sales_store_created_idx on public.sales (store_id, created_at);
create index if not exists store_payouts_store_completed_idx on public.store_payouts (store_id, completed_at) where status = 'completed';

-- ---------------------------------------------------------------------------------------------
-- 1. Units the caller administers (never a global list, never the request header).
create function private.administered_units()
returns table (store_id uuid)
language sql stable security definer set search_path = '' as $$
  select x.store_id from (
    select m.store_id from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.role = 'store_admin' and m.store_id is not null
    union
    select l.store_id from public.store_branch_access l
    join public.user_memberships m on m.user_id = l.user_id and m.active and m.role in ('store_admin', 'store_staff')
    where l.user_id = (select auth.uid()) and l.role = 'store_admin' and l.store_id is distinct from m.store_id
  ) x
  join public.stores s on s.id = x.store_id and s.active
  where (select private.mfa_satisfied())
$$;
revoke all on function private.administered_units() from public, anon;
grant execute on function private.administered_units() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Summary per administered unit. Each figure comes from its own aggregate by store (no join between sales,
-- applications and payouts, so nothing is counted twice) over the full data, summed as bigint cents.
-- Period: calendar days of America/Sao_Paulo, [p_from 00:00, p_to + 1 day 00:00). Sales are counted by the day the sale
-- was completed (sales.created_at); cancelled sales are those of the period that were cancelled since. Proposals waiting
-- and advances to receive/in review describe NOW; advances completed use the day the transfer completed.
create function public.owner_units_summary(p_from date, p_to date, p_store uuid default null)
returns table (store_id uuid, name text, city text, state text, is_first boolean,
  sales_count bigint, sales_cents bigint, sales_cancelled_count bigint,
  applications_waiting bigint,
  advances_open_count bigint, advances_open_cents bigint,
  advances_completed_count bigint, advances_completed_cents bigint,
  advances_review_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_from timestamptz; v_to timestamptz; v_units uuid[];
begin
  select array_agg(u.store_id) into v_units from private.administered_units() u;
  if v_units is null then raise exception 'no administered unit' using errcode = '42501'; end if;
  if p_store is not null and not (p_store = any(v_units)) then raise exception 'unit not administered' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1830 then raise exception 'invalid period' using errcode = '22023'; end if;
  v_from := (p_from::timestamp) at time zone 'America/Sao_Paulo';
  v_to := ((p_to + 1)::timestamp) at time zone 'America/Sao_Paulo';
  if p_store is not null then v_units := array[p_store]; end if;
  return query
  select s.id, s.name, s.city, s.state,
    exists (select 1 from public.user_memberships m where m.user_id = (select auth.uid()) and m.store_id = s.id),
    coalesce(sa.n, 0), coalesce(sa.cents, 0), coalesce(sa.cancelled, 0),
    coalesce(ap.waiting, 0),
    coalesce(po.open_n, 0), coalesce(po.open_cents, 0), coalesce(po.done_n, 0), coalesce(po.done_cents, 0), coalesce(po.review_n, 0)
  from public.stores s
  left join lateral (
    select count(*) filter (where x.status <> 'cancelled') as n,
           coalesce(sum(x.sale_amount_cents) filter (where x.status <> 'cancelled'), 0)::bigint as cents,
           count(*) filter (where x.status = 'cancelled') as cancelled
    from public.sales x where x.store_id = s.id and x.created_at >= v_from and x.created_at < v_to) sa on true
  left join lateral (
    select count(*) as waiting from public.applications a where a.store_id = s.id and a.status in ('submitted', 'in_review')) ap on true
  left join lateral (
    select count(*) filter (where p.status in ('awaiting_approval', 'pending', 'processing')) as open_n,
           coalesce(sum(p.amount_cents) filter (where p.status in ('awaiting_approval', 'pending', 'processing')), 0)::bigint as open_cents,
           count(*) filter (where p.status = 'completed' and p.completed_at >= v_from and p.completed_at < v_to) as done_n,
           coalesce(sum(p.amount_cents) filter (where p.status = 'completed' and p.completed_at >= v_from and p.completed_at < v_to), 0)::bigint as done_cents,
           count(*) filter (where p.status = 'failed') as review_n
    from public.store_payouts p where p.store_id = s.id and p.status in ('awaiting_approval', 'pending', 'processing', 'completed', 'failed')) po on true
  where s.id = any(v_units)
  order by 5 desc, s.name;
end;
$$;
revoke all on function public.owner_units_summary(date, date, uuid) from public, anon;
grant execute on function public.owner_units_summary(date, date, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Team access per unit.
-- Who the caller may manage in p_store: administrator of p_store, and p_store is the unit of this request.
create function private.assert_unit_admin(p_store uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_store is null or p_store is distinct from (select private.current_store_id())
    or (select private.unit_role(p_store::text)) is distinct from 'store_admin' then
    raise exception 'store admin access required' using errcode = '42501';
  end if;
end; $$;
revoke all on function private.assert_unit_admin(uuid) from public, anon;
grant execute on function private.assert_unit_admin(uuid) to authenticated;

-- The role/profile a person has in one unit (null role = no access there): first unit in the membership, else the link.
create function private.unit_staff_role(p_user uuid, p_store uuid)
returns table (role text, staff_profile text, staff_permissions jsonb, is_first boolean)
language sql stable security definer set search_path = '' as $$
  select m.role, m.staff_profile, m.staff_permissions, true from public.user_memberships m
  where m.user_id = p_user and m.store_id = p_store and m.role in ('store_admin', 'store_staff')
  union all
  select l.role, l.staff_profile, l.staff_permissions, false from public.store_branch_access l
  join public.user_memberships m on m.user_id = l.user_id and m.role in ('store_admin', 'store_staff')
  where l.user_id = p_user and l.store_id = p_store and m.store_id is distinct from p_store
  limit 1
$$;
revoke all on function private.unit_staff_role(uuid, uuid) from public, anon, authenticated;

-- People the administrator of p_store can link: staff of the units they administer who have no access to p_store yet.
-- Only people from the caller's own teams; there is no search by e-mail and nobody else is listed.
create function public.unit_team_candidates(p_store_id uuid)
returns table (user_id uuid, email text, display_name text, units text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.assert_unit_admin(p_store_id);
  return query
  select m.user_id, u.email::text, m.display_name, string_agg(distinct s.name, ', ' order by s.name)
  from public.user_memberships m
  join auth.users u on u.id = m.user_id
  cross join lateral (
    select a.store_id from private.administered_units() a where a.store_id <> p_store_id) adm
  cross join lateral private.unit_staff_role(m.user_id, adm.store_id) r
  join public.stores s on s.id = adm.store_id
  where m.active and m.role in ('store_admin', 'store_staff') and m.user_id <> (select auth.uid())
    and r.role = 'store_staff'
    and not exists (select 1 from private.unit_staff_role(m.user_id, p_store_id))
  group by m.user_id, u.email, m.display_name
  order by 3, 2;
end;
$$;
revoke all on function public.unit_team_candidates(uuid) from public, anon;
grant execute on function public.unit_team_candidates(uuid) to authenticated;

-- For the team list of p_store: how many OTHER units each person reaches, so the screen offers "remover desta unidade"
-- only when it will not take away the person's only access. Counts only; other owners' units are never named.
create function public.unit_staff_scope(p_store_id uuid)
returns table (user_id uuid, other_units integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.assert_unit_admin(p_store_id);
  return query
  select m.user_id, (case when m.store_id = p_store_id then 0 else 1 end
    + (select count(*) from public.store_branch_access l where l.user_id = m.user_id and l.store_id not in (p_store_id, m.store_id)))::integer
  from public.user_memberships m
  where m.role in ('store_admin', 'store_staff')
    and (m.store_id = p_store_id or exists (select 1 from public.store_branch_access l where l.user_id = m.user_id and l.store_id = p_store_id));
end;
$$;
revoke all on function public.unit_staff_scope(uuid) from public, anon;
grant execute on function public.unit_staff_scope(uuid) to authenticated;

-- Grants a staff profile in p_store to a person who is already staff of a unit the caller administers.
-- Returns ok | already | inactive | not_eligible. Never creates admins/operators and never touches the person's other units.
create function public.grant_unit_staff_access(p_user_id uuid, p_store_id uuid, p_profile text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_member public.user_memberships; v_here record; v_eligible boolean;
begin
  perform private.assert_unit_admin(p_store_id);
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  if p_profile is null or p_profile not in ('gerente', 'vendedor', 'caixa') then raise exception 'invalid profile' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found or v_member.role not in ('store_admin', 'store_staff') then return 'not_eligible'; end if;
  -- Eligible only if the person is staff (not administrator) of a unit the caller administers.
  select exists (
    select 1 from private.administered_units() a
    cross join lateral private.unit_staff_role(p_user_id, a.store_id) r
    where a.store_id <> p_store_id and r.role = 'store_staff') into v_eligible;
  if not v_eligible then return 'not_eligible'; end if;
  if not v_member.active then return 'inactive'; end if;
  select * into v_here from private.unit_staff_role(p_user_id, p_store_id);
  if found then return case when v_here.role = 'store_staff' then 'already' else 'not_eligible' end; end if;
  insert into public.store_branch_access (user_id, store_id, role, staff_profile, staff_permissions, created_by)
  values (p_user_id, p_store_id, 'store_staff', p_profile, '{}'::jsonb, (select auth.uid()))
  on conflict (user_id, store_id) do nothing;
  if not found then return 'already'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.unit_staff_granted', jsonb_build_object('target_user_id', p_user_id, 'staff_profile', p_profile));
  return 'ok';
end; $$;
revoke all on function public.grant_unit_staff_access(uuid, uuid, text) from public, anon;
grant execute on function public.grant_unit_staff_access(uuid, uuid, text) to authenticated;

-- Changes the profile a staff member has in p_store (only there). Returns ok | not_found.
create function public.set_unit_staff_profile(p_user_id uuid, p_store_id uuid, p_profile text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_member public.user_memberships; v_here record;
begin
  perform private.assert_unit_admin(p_store_id);
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  if p_profile is null or p_profile not in ('gerente', 'vendedor', 'caixa') then raise exception 'invalid profile' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found then return 'not_found'; end if;
  select * into v_here from private.unit_staff_role(p_user_id, p_store_id);
  if not found or v_here.role <> 'store_staff' then return 'not_found'; end if;
  if v_here.is_first then
    update public.user_memberships set staff_profile = p_profile where user_id = p_user_id;
    update public.store_branch_access set staff_profile = p_profile where user_id = p_user_id and store_id = p_store_id;
  else
    update public.store_branch_access set staff_profile = p_profile where user_id = p_user_id and store_id = p_store_id;
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.unit_staff_profile', jsonb_build_object('target_user_id', p_user_id, 'staff_profile', p_profile));
  return 'ok';
end; $$;
revoke all on function public.set_unit_staff_profile(uuid, uuid, text) from public, anon;
grant execute on function public.set_unit_staff_profile(uuid, uuid, text) to authenticated;

-- Removes a staff member's access to p_store only. Returns ok | already | only_unit | not_staff.
-- Extra unit: drops that link. First unit: the person's first unit moves, in the same transaction, to their oldest
-- remaining link (keeping the role, profile and permissions they already have there), so the other units keep working.
-- A person whose only unit is p_store is not removed here (that would lock the account: use "Desativar").
create function public.revoke_unit_staff_access(p_user_id uuid, p_store_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_member public.user_memberships; v_here record; v_next public.store_branch_access;
begin
  perform private.assert_unit_admin(p_store_id);
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found then return 'already'; end if;
  select * into v_here from private.unit_staff_role(p_user_id, p_store_id);
  if not found then return 'already'; end if;
  if v_here.role <> 'store_staff' then return 'not_staff'; end if;
  if v_here.is_first then
    select l.* into v_next from public.store_branch_access l join public.stores s on s.id = l.store_id and s.active
    where l.user_id = p_user_id and l.store_id <> p_store_id order by l.created_at, l.store_id limit 1;
    if not found then return 'only_unit'; end if;
    update public.user_memberships set store_id = v_next.store_id, role = v_next.role, staff_profile = v_next.staff_profile,
      staff_permissions = coalesce(v_next.staff_permissions, '{}'::jsonb)
    where user_id = p_user_id;
  end if;
  delete from public.store_branch_access where user_id = p_user_id and store_id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.unit_staff_revoked',
    jsonb_build_object('target_user_id', p_user_id, 'was_first_unit', v_here.is_first, 'moved_to', case when v_here.is_first then v_next.store_id end));
  return 'ok';
end; $$;
revoke all on function public.revoke_unit_staff_access(uuid, uuid) from public, anon;
grant execute on function public.revoke_unit_staff_access(uuid, uuid) to authenticated;
