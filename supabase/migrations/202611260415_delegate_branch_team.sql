create table private.branch_team_delegations (
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  matrix_id uuid not null references public.stores(id) on delete cascade,
  granted_by uuid not null references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  primary key(store_id,user_id),
  check(store_id<>matrix_id and user_id<>granted_by)
);
alter table private.branch_team_delegations enable row level security;
revoke all on private.branch_team_delegations from public,anon,authenticated,service_role;
create index branch_team_delegations_user_idx on private.branch_team_delegations(user_id);
create index branch_team_delegations_grantor_idx on private.branch_team_delegations(granted_by);
create index branch_team_delegations_matrix_idx on private.branch_team_delegations(matrix_id);

create function private.branch_team_editable_capabilities()
returns text[] language sql immutable set search_path='' as $$
  select array['propostas_atribuir','produtos_ler','estoque_ler','agenda_ler','agenda_editar','pos_venda_ler','suporte_ler','suporte_editar'];
$$;

create function private.delegated_branch_team_matrix()
returns uuid language sql stable set search_path='' as $$
  select d.matrix_id from private.branch_team_delegations d
  join public.stores s on s.id=d.store_id and s.active and s.parent_store_id=d.matrix_id
  join public.stores root on root.id=d.matrix_id and root.active and root.parent_store_id is null
  join private.store_network_admins n on n.store_id=d.matrix_id and n.user_id=d.granted_by
  join public.user_memberships m on m.user_id=n.user_id and m.store_id=n.store_id and m.active and m.role='store_admin'
  where d.user_id=(select auth.uid()) and d.store_id=(select private.current_store_id())
    and (select private.unit_role(d.store_id::text))='store_admin';
$$;

create function public.can_edit_delegated_branch_team()
returns boolean language sql stable security definer set search_path='' as $$
  select (select private.delegated_branch_team_matrix()) is not null;
$$;

create function public.network_branch_team_managers(p_store_id uuid default null)
returns table(store_id uuid,user_id uuid,name text,delegated boolean)
language sql stable security definer set search_path='' as $$
  with units as materialized (
    select s.id from private.network_units() n join public.stores s on s.id=n.store_id
    where s.parent_store_id=(select private.network_root_id()) and (p_store_id is null or s.id=p_store_id)
  ), candidates as (
    select s.id as unit_id,m.user_id from units s join public.user_memberships m on m.store_id=s.id and m.role='store_admin'
    union
    select s.id,l.user_id from units s join public.store_branch_access l on l.store_id=s.id and l.role='store_admin'
  )
  select c.unit_id,c.user_id,coalesce(nullif(m.display_name,''),u.email::text,'Responsável'),d.user_id is not null
  from candidates c join public.user_memberships m on m.user_id=c.user_id and m.active
  join auth.users u on u.id=c.user_id and u.deleted_at is null and not u.is_anonymous
  left join private.branch_team_delegations d on d.store_id=c.unit_id and d.user_id=c.user_id and d.granted_by=(select auth.uid())
    and d.matrix_id=(select private.network_root_id())
  where c.user_id is distinct from (select auth.uid())
    and (select r.role from private.unit_staff_role(c.user_id,c.unit_id) r)='store_admin'
  order by c.unit_id,lower(coalesce(m.display_name,u.email::text)),c.user_id;
$$;

create function public.set_network_branch_team_delegation(p_store_id uuid,p_user_id uuid,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
declare v_matrix uuid:=(select private.network_root_id()); v_actor uuid:=(select auth.uid());
begin
  if v_matrix is null or p_enabled is null or p_user_id is null or p_user_id=v_actor then
    raise exception 'network branch delegation denied' using errcode='42501';
  end if;
  perform 1 from public.stores where id=v_matrix and active for share;
  if not found or v_matrix is distinct from (select private.network_root_id()) then
    raise exception 'network branch delegation denied' using errcode='42501';
  end if;
  perform 1 from public.stores where id=p_store_id and parent_store_id=v_matrix and (active or not p_enabled) for share;
  if not found then raise exception 'network branch delegation denied' using errcode='42501'; end if;
  if p_enabled then
    perform 1 from public.network_branch_team_managers(p_store_id) r where r.user_id=p_user_id;
    if not found then raise exception 'active branch administrator required' using errcode='42501'; end if;
    insert into private.branch_team_delegations(store_id,user_id,matrix_id,granted_by) values(p_store_id,p_user_id,v_matrix,v_actor)
    on conflict(store_id,user_id) do update set matrix_id=excluded.matrix_id,granted_by=excluded.granted_by,granted_at=now()
    where (branch_team_delegations.matrix_id,branch_team_delegations.granted_by) is distinct from (excluded.matrix_id,excluded.granted_by);
  else
    delete from private.branch_team_delegations where store_id=p_store_id and user_id=p_user_id and matrix_id=v_matrix;
  end if;
  if found then
    insert into public.audit_events(store_id,actor_id,event_type,details) values(p_store_id,v_actor,'store.branch_team_delegation_changed',
      jsonb_build_object('target_user_id',p_user_id,'matrix_id',v_matrix,'enabled',p_enabled));
  end if;
end;
$$;

create function public.save_delegated_branch_staff_permissions(p_user_id uuid,p_permissions jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid());
  v_matrix uuid:=(select private.delegated_branch_team_matrix()); v_member public.user_memberships;
  v_grant record; v_permissions jsonb; v_caps text[]:=private.branch_team_editable_capabilities();
begin
  if v_matrix is null or p_user_id is null or p_user_id=v_actor then raise exception 'branch team delegation required' using errcode='42501'; end if;
  if not private.valid_staff_permissions(p_permissions) or p_permissions='{}'::jsonb or p_permissions-v_caps<>'{}'::jsonb then
    raise exception 'permissions outside branch delegation' using errcode='22023';
  end if;
  perform 1 from public.stores where id=v_matrix and active for share;
  if not found then raise exception 'branch team delegation required' using errcode='42501'; end if;
  perform 1 from public.stores where id=v_store and parent_store_id=v_matrix and active for share;
  if not found then raise exception 'branch team delegation required' using errcode='42501'; end if;
  perform 1 from private.branch_team_delegations where store_id=v_store and user_id=v_actor for share;
  if not found or v_matrix is distinct from (select private.delegated_branch_team_matrix()) then
    raise exception 'branch team delegation required' using errcode='42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('network-staff:'||p_user_id::text,0));
  select * into v_member from public.user_memberships where user_id=p_user_id for update;
  if not found or not v_member.active then raise exception 'active staff member required' using errcode='42501'; end if;
  select * into v_grant from private.unit_staff_role(p_user_id,v_store);
  if not found or v_grant.role<>'store_staff' then raise exception 'staff member outside branch' using errcode='42501'; end if;
  if v_matrix is distinct from (select private.delegated_branch_team_matrix()) then
    raise exception 'branch team delegation required' using errcode='42501';
  end if;
  v_permissions:=v_grant.staff_permissions||p_permissions;
  if v_permissions=v_grant.staff_permissions then return; end if;
  if v_grant.is_first then
    update public.user_memberships set staff_permissions=v_permissions where user_id=p_user_id and store_id=v_store and role='store_staff';
  else
    update public.store_branch_access set staff_permissions=v_permissions where user_id=p_user_id and store_id=v_store and role='store_staff';
  end if;
  if not found then raise exception 'staff grant changed' using errcode='40001'; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details) values(v_store,v_actor,'store.branch_staff_permissions_saved',
    jsonb_build_object('target_user_id',p_user_id,'matrix_id',v_matrix,
      'before',v_grant.staff_permissions,'after',v_permissions));
end;
$$;

revoke all on function private.branch_team_editable_capabilities(),private.delegated_branch_team_matrix(),public.can_edit_delegated_branch_team(),
  public.network_branch_team_managers(uuid),public.set_network_branch_team_delegation(uuid,uuid,boolean),public.save_delegated_branch_staff_permissions(uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.can_edit_delegated_branch_team(),public.network_branch_team_managers(uuid),
  public.set_network_branch_team_delegation(uuid,uuid,boolean),public.save_delegated_branch_staff_permissions(uuid,jsonb) to authenticated;
