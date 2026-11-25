-- Authorize one verified direct administrator of the matrix without creating persistent admin links on branches.
create table private.store_network_admins (
  store_id uuid primary key references public.stores(id),
  user_id uuid not null unique references auth.users(id) on delete cascade
);
alter table private.store_network_admins enable row level security;
revoke all on private.store_network_admins from public, anon, authenticated;

create function public.set_store_network_admin(p_store_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_previous uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator admin required' using errcode = '42501'; end if;
  perform 1 from public.stores s where s.id = p_store_id and s.parent_store_id is null for update;
  if not found then raise exception 'matrix not found' using errcode = 'P0002'; end if;
  select n.user_id into v_previous from private.store_network_admins n where n.store_id = p_store_id;
  if p_user_id is not null then
    if not exists (select 1 from public.stores s where s.id = p_store_id and s.active)
      or not exists (select 1 from public.stores b where b.parent_store_id = p_store_id and b.active)
      or not exists (select 1 from public.user_memberships m where m.user_id = p_user_id
        and m.store_id = p_store_id and m.role = 'store_admin' and m.active) then
      raise exception 'active matrix and direct administrator required' using errcode = '22023';
    end if;
    insert into private.store_network_admins (store_id, user_id) values (p_store_id, p_user_id)
    on conflict (store_id) do update set user_id = excluded.user_id;
  else
    delete from private.store_network_admins where store_id = p_store_id;
  end if;
  if v_previous is distinct from p_user_id then
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (p_store_id, (select auth.uid()), 'store.network_admin_changed',
      jsonb_build_object('previous_user_id', v_previous, 'target_user_id', p_user_id));
  end if;
end;
$$;
revoke all on function public.set_store_network_admin(uuid, uuid) from public, anon;
grant execute on function public.set_store_network_admin(uuid, uuid) to authenticated;

create function public.operator_store_network_admin(p_store_id uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator admin required' using errcode = '42501'; end if;
  return (select n.user_id from private.store_network_admins n where n.store_id = p_store_id);
end;
$$;
revoke all on function public.operator_store_network_admin(uuid) from public, anon;
grant execute on function public.operator_store_network_admin(uuid) to authenticated;

create function private.network_root_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select n.store_id from private.store_network_admins n
  join public.user_memberships m on m.user_id = n.user_id and m.store_id = n.store_id
    and m.active and m.role = 'store_admin'
  join public.stores s on s.id = n.store_id and s.active and s.parent_store_id is null
  where n.user_id = (select auth.uid()) and (select private.mfa_satisfied())
$$;

create function private.network_units()
returns table (store_id uuid) language sql stable security definer set search_path = '' as $$
  select s.id from (select private.network_root_id() as id) root
  join public.stores s on s.id = root.id or s.parent_store_id = root.id
  where s.active
$$;
revoke all on function private.network_root_id(), private.network_units() from public, anon, authenticated;

create function public.my_store_network()
returns table (store_id uuid, name text, city text, state text, is_head_office boolean, active boolean, neighborhood text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.city, s.state, s.id = root.id, s.active, s.neighborhood
  from (select private.network_root_id() as id) root
  join public.stores s on s.id = root.id or s.parent_store_id = root.id
  order by (s.id = root.id) desc, s.name, s.id
$$;
revoke all on function public.my_store_network() from public, anon;
grant execute on function public.my_store_network() to authenticated;

-- Effective access includes explicit legacy links and inherited administration once per unit.
create function private.account_store_units(p_store_id uuid)
returns table (store_id uuid, role text, staff_profile text, staff_permissions jsonb, is_first boolean)
language sql stable security definer set search_path = '' as $$
  with me as (
    select m.* from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.role in ('store_admin', 'store_staff')
      and (select private.mfa_satisfied())
  ), access as (
    select m.store_id, m.role, m.staff_profile, m.staff_permissions, true as is_first, 0 as priority
    from me m where m.store_id is not null and (p_store_id is null or m.store_id = p_store_id)
    union all
    select n.store_id, 'store_admin', null, '{}'::jsonb, false, 1
    from private.network_units() n where p_store_id is null or n.store_id = p_store_id
    union all
    select l.store_id, l.role, l.staff_profile, l.staff_permissions, false, 2
    from me m join public.store_branch_access l on l.user_id = m.user_id
    where l.store_id is distinct from m.store_id and (p_store_id is null or l.store_id = p_store_id)
  )
  select distinct on (a.store_id) a.store_id, a.role, a.staff_profile, a.staff_permissions, a.is_first
  from access a order by a.store_id, a.priority
$$;
revoke all on function private.account_store_units(uuid) from public, anon, authenticated;

create or replace function private.active_unit()
returns table (store_id uuid, role text, staff_profile text, staff_permissions jsonb)
language sql stable security definer set search_path = '' as $$
  with request as (
    select case when coalesce(nullif(current_setting('request.headers', true), '')::jsonb ? 'x-active-store', false)
      then private.requested_store_id()
      else (select m.store_id from public.user_memberships m where m.user_id = (select auth.uid()))
    end as store_id
  )
  select u.store_id, u.role, u.staff_profile, u.staff_permissions
  from request r join public.stores s on s.id = r.store_id and s.active
  cross join lateral private.account_store_units(s.id) u
$$;

create or replace function private.unit_role(p_store text)
returns text language sql stable security definer set search_path = '' as $$
  select u.role from public.stores s
  cross join lateral private.account_store_units(s.id) u
  where s.id = case when p_store ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then p_store::uuid end and s.active
$$;

create or replace function private.administered_units()
returns table (store_id uuid) language sql stable security definer set search_path = '' as $$
  select u.store_id from private.account_store_units(null) u
  join public.stores s on s.id = u.store_id and s.active
  where u.role = 'store_admin'
$$;

create or replace function public.current_unit()
returns table (store_id uuid, role text, staff_profile text, staff_permissions jsonb, units integer)
language sql stable security definer set search_path = '' as $$
  select u.store_id, u.role, u.staff_profile, u.staff_permissions,
    (select count(*)::integer from private.account_store_units(null))
  from public.user_memberships m
  left join private.active_unit() u on true
  where m.user_id = (select auth.uid()) and m.active and m.role in ('store_admin', 'store_staff')
$$;

create or replace function public.my_units()
returns table (store_id uuid, name text, city text, state text, role text, is_first boolean, active boolean,
  blocked boolean, billing text, billing_start date, open_fees integer, overdue_fees integer)
language sql stable security definer set search_path = '' as $$
  select s.id, case when s.parent_store_id is not null then concat_ws(' · ', s.name, nullif(trim(s.neighborhood), '')) else s.name end,
    s.city, s.state, x.role, x.is_first, s.active,
    case when x.role = 'store_admin' then private.store_is_blocked(s.id) end,
    case when x.role <> 'store_admin' then null
      when private.store_is_blocked(s.id) then 'blocked'
      when f.overdue_n > 0 then 'overdue'
      when f.open_n > 0 then 'open'
      when s.billing_start_on > t.d then 'trial'
      else 'ok' end,
    case when x.role = 'store_admin' then s.billing_start_on end,
    case when x.role = 'store_admin' then f.open_n end,
    case when x.role = 'store_admin' then f.overdue_n end
  from private.account_store_units(null) x
  join public.stores s on s.id = x.store_id
  cross join (select (now() at time zone 'America/Sao_Paulo')::date as d) t
  cross join lateral (
    select count(*) filter (where sf.status = 'open')::integer as open_n,
           count(*) filter (where sf.status = 'open' and sf.due_on < t.d)::integer as overdue_n
    from public.store_fees sf where sf.store_id = s.id) f
  order by x.is_first desc, s.name, s.id
$$;

create function public.store_team_is_centralized(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.stores s
    join private.store_network_admins n on n.store_id = coalesce(s.parent_store_id, s.id)
    join public.stores root on root.id = n.store_id and root.active and root.parent_store_id is null
    join public.user_memberships m on m.user_id = n.user_id and m.store_id = root.id and m.active and m.role = 'store_admin'
    where s.id = p_store_id and (select private.unit_role(s.id::text)) = 'store_admin'
  )
$$;
revoke all on function public.store_team_is_centralized(uuid) from public, anon;
grant execute on function public.store_team_is_centralized(uuid) to authenticated;

create or replace function private.assert_primary_unit_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or public.store_team_is_centralized(v_store) or not exists (
    select 1 from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.store_id = v_store and m.role = 'store_admin' and m.active
  ) then
    raise exception 'primary store admin access required' using errcode = '42501';
  end if;
end;
$$;
