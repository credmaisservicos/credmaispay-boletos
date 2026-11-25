-- Store team mutations belong to the store's direct administrator. A branch-linked admin is read-only here.
create function private.assert_primary_unit_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if (select private.current_store_id()) is null or not exists (
    select 1 from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.store_id = (select private.current_store_id())
      and m.role = 'store_admin' and m.active
  ) then
    raise exception 'primary store admin access required' using errcode = '42501';
  end if;
end; $$;
revoke all on function private.assert_primary_unit_admin() from public, anon;
grant execute on function private.assert_primary_unit_admin() to authenticated;

create or replace function public.assign_store_staff(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store_id uuid := (select private.current_store_id()); v_existing public.user_memberships;
begin
  perform private.assert_primary_unit_admin();
  if not exists (select 1 from public.stores where id = v_store_id and active) then raise exception 'active store required' using errcode = 'P0002'; end if;
  select * into v_existing from public.user_memberships where user_id = p_user_id for update;
  if found and (v_existing.role <> 'store_staff' or v_existing.store_id is distinct from v_store_id) then raise exception 'user belongs to another store or role' using errcode = '23505'; end if;
  insert into public.user_memberships (user_id, store_id, role, active) values (p_user_id, v_store_id, 'store_staff', true)
  on conflict (user_id) do update set active = true
    where user_memberships.store_id = excluded.store_id and user_memberships.role = 'store_staff';
  if not found then raise exception 'user belongs to another store or role' using errcode = '23505'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store_id, (select auth.uid()), 'store.member_assigned', jsonb_build_object('target_user_id', p_user_id, 'role', 'store_staff', 'by', 'store_admin'));
end; $$;

create or replace function public.set_store_staff_active(p_user_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store_id uuid := (select private.current_store_id()); v_membership public.user_memberships;
begin
  perform private.assert_primary_unit_admin();
  if p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  select * into v_membership from public.user_memberships where user_id = p_user_id for update;
  if not found or v_membership.store_id is distinct from v_store_id or v_membership.role <> 'store_staff' then raise exception 'staff member not found' using errcode = 'P0002'; end if;
  update public.user_memberships set active = coalesce(p_active, false) where user_id = p_user_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store_id, (select auth.uid()), 'store.member_status_changed', jsonb_build_object('target_user_id', p_user_id, 'active', p_active, 'by', 'store_admin'));
end; $$;

create or replace function public.set_store_staff_profile(p_user_id uuid, p_profile text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  perform private.assert_primary_unit_admin();
  if p_profile is not null and p_profile not in ('gerente', 'vendedor', 'caixa') then raise exception 'invalid profile' using errcode = '22023'; end if;
  update public.user_memberships set staff_profile = p_profile where user_id = p_user_id and store_id = v_store and role = 'store_staff';
  if not found then raise exception 'staff member not found' using errcode = 'P0002'; end if;
  update public.store_branch_access set staff_profile = p_profile where user_id = p_user_id and store_id = v_store;
end; $$;

create or replace function public.set_store_staff_permissions(p_user_id uuid, p_permissions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  perform private.assert_primary_unit_admin();
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  if p_permissions is null or jsonb_typeof(p_permissions) <> 'object'
    or (p_permissions - array['vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos']) <> '{}'::jsonb
    or jsonb_path_exists(p_permissions, '$.* ? (@.type() != "boolean")') then raise exception 'invalid permissions' using errcode = '22023'; end if;
  update public.user_memberships set staff_permissions = p_permissions where user_id = p_user_id and store_id = v_store and role = 'store_staff';
  if not found then raise exception 'staff member not found' using errcode = 'P0002'; end if;
  update public.store_branch_access set staff_permissions = p_permissions where user_id = p_user_id and store_id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.member_permissions_changed', jsonb_build_object('target_user_id', p_user_id, 'permissions', p_permissions, 'by', 'store_admin'));
end; $$;

create or replace function public.set_member_display_name(p_user_id uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_name text := nullif(trim(coalesce(p_name, '')), '');
begin
  if v_name is not null and length(v_name) not between 2 and 80 then raise exception 'invalid name' using errcode = '22023'; end if;
  if p_user_id = (select auth.uid()) then update public.user_memberships set display_name = v_name where user_id = p_user_id; return; end if;
  perform private.assert_primary_unit_admin();
  update public.user_memberships set display_name = v_name where user_id = p_user_id and store_id = v_store and role in ('store_admin', 'store_staff');
  if not found then raise exception 'member not found' using errcode = 'P0002'; end if;
end; $$;

create or replace function public.end_user_sessions(p_user_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_count integer;
begin
  if p_user_id is null then raise exception 'user required' using errcode = '22023'; end if;
  if (select private.operator_can('admin')) then
    select m.store_id into v_store from public.user_memberships m where m.user_id = p_user_id limit 1;
  else
    perform private.assert_primary_unit_admin();
    if not exists (select 1 from public.user_memberships m where m.user_id = p_user_id and m.store_id = (select private.current_store_id()) and m.role in ('store_admin', 'store_staff')) then raise exception 'access denied' using errcode = '42501'; end if;
    v_store := (select private.current_store_id());
  end if;
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics v_count = row_count;
  insert into public.security_events (actor_id, event_type, store_id, target_user_id, details)
  values ((select auth.uid()), 'sessions.ended', v_store, p_user_id, jsonb_build_object('sessions', v_count));
  return v_count;
end $$;

create or replace function public.set_staff_visibility(p_own_only boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  perform private.assert_primary_unit_admin();
  update public.stores set staff_sees_own_only = coalesce(p_own_only, false) where id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.staff_visibility', jsonb_build_object('own_only', coalesce(p_own_only, false)));
end; $$;

create or replace function public.grant_unit_staff_access(p_user_id uuid, p_store_id uuid, p_profile text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_member public.user_memberships; v_here record; v_eligible boolean;
begin
  perform private.assert_unit_admin(p_store_id); perform private.assert_primary_unit_admin();
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  if p_profile is null or p_profile not in ('gerente', 'vendedor', 'caixa') then raise exception 'invalid profile' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found or v_member.role not in ('store_admin', 'store_staff') then return 'not_eligible'; end if;
  select exists (select 1 from private.administered_units() a cross join lateral private.unit_staff_role(p_user_id, a.store_id) r where a.store_id <> p_store_id and r.role = 'store_staff') into v_eligible;
  if not v_eligible then return 'not_eligible'; end if;
  if not v_member.active then return 'inactive'; end if;
  select * into v_here from private.unit_staff_role(p_user_id, p_store_id);
  if found then return case when v_here.role = 'store_staff' then 'already' else 'not_eligible' end; end if;
  insert into public.store_branch_access (user_id, store_id, role, staff_profile, staff_permissions, created_by)
  values (p_user_id, p_store_id, 'store_staff', p_profile, '{}'::jsonb, (select auth.uid())) on conflict (user_id, store_id) do nothing;
  if not found then return 'already'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (p_store_id, (select auth.uid()), 'store.unit_staff_granted', jsonb_build_object('target_user_id', p_user_id, 'staff_profile', p_profile));
  return 'ok';
end; $$;

create or replace function public.set_unit_staff_profile(p_user_id uuid, p_store_id uuid, p_profile text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_member public.user_memberships; v_here record;
begin
  perform private.assert_unit_admin(p_store_id); perform private.assert_primary_unit_admin();
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  if p_profile is null or p_profile not in ('gerente', 'vendedor', 'caixa') then raise exception 'invalid profile' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found then return 'not_found'; end if;
  select * into v_here from private.unit_staff_role(p_user_id, p_store_id);
  if not found or v_here.role <> 'store_staff' then return 'not_found'; end if;
  if v_here.is_first then
    update public.user_memberships set staff_profile = p_profile where user_id = p_user_id;
    update public.store_branch_access set staff_profile = p_profile where user_id = p_user_id and store_id = p_store_id;
  else update public.store_branch_access set staff_profile = p_profile where user_id = p_user_id and store_id = p_store_id; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (p_store_id, (select auth.uid()), 'store.unit_staff_profile', jsonb_build_object('target_user_id', p_user_id, 'staff_profile', p_profile));
  return 'ok';
end; $$;

create or replace function public.revoke_unit_staff_access(p_user_id uuid, p_store_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_member public.user_memberships; v_here record; v_next public.store_branch_access;
begin
  perform private.assert_unit_admin(p_store_id); perform private.assert_primary_unit_admin();
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found then return 'already'; end if;
  select * into v_here from private.unit_staff_role(p_user_id, p_store_id);
  if not found then return 'already'; end if;
  if v_here.role <> 'store_staff' then return 'not_staff'; end if;
  if v_here.is_first then
    select l.* into v_next from public.store_branch_access l join public.stores s on s.id = l.store_id and s.active where l.user_id = p_user_id and l.store_id <> p_store_id order by l.created_at, l.store_id limit 1;
    if not found then return 'only_unit'; end if;
    update public.user_memberships set store_id = v_next.store_id, role = v_next.role, staff_profile = v_next.staff_profile, staff_permissions = coalesce(v_next.staff_permissions, '{}'::jsonb) where user_id = p_user_id;
  end if;
  delete from public.store_branch_access where user_id = p_user_id and store_id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (p_store_id, (select auth.uid()), 'store.unit_staff_revoked', jsonb_build_object('target_user_id', p_user_id, 'was_first_unit', v_here.is_first, 'moved_to', case when v_here.is_first then v_next.store_id end));
  return 'ok';
end; $$;
