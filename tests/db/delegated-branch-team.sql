-- requires: store-network-overview.sql

select set_config('qa.net.team_branch_two',gen_random_uuid()::text,true);
select set_config('qa.net.team_local_staff',gen_random_uuid()::text,true);
select set_config('qa.net.team_linked_staff',gen_random_uuid()::text,true);
select set_config('qa.net.team_other_staff',gen_random_uuid()::text,true);
insert into public.stores(id,name,slug,parent_store_id) values(current_setting('qa.net.team_branch_two')::uuid,'QA Segunda Filial',
  'qa-team-'||current_setting('qa.net.team_branch_two'),current_setting('qa.net.root')::uuid);
insert into auth.users(id,email)
select uid::uuid,uid||'@example.invalid' from unnest(array[current_setting('qa.net.team_local_staff'),
  current_setting('qa.net.team_linked_staff'),current_setting('qa.net.team_other_staff')]) item(uid);
insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions) values
  (current_setting('qa.net.team_local_staff')::uuid,current_setting('qa.net.branch')::uuid,'store_staff','vendedor',
    '{"financeiro_ler":true,"propostas_aceite":false,"agenda_editar":false}'),
  (current_setting('qa.net.team_linked_staff')::uuid,current_setting('qa.net.other')::uuid,'store_staff','caixa','{"suporte_ler":true}'),
  (current_setting('qa.net.team_other_staff')::uuid,current_setting('qa.net.team_branch_two')::uuid,'store_staff','vendedor','{}');
insert into public.store_branch_access(user_id,store_id,role,staff_profile,staff_permissions) values
  (current_setting('qa.net.team_linked_staff')::uuid,current_setting('qa.net.branch')::uuid,'store_staff','gerente','{"suporte_ler":true,"mensalidade_pagar":false}'),
  (current_setting('qa.net.local')::uuid,current_setting('qa.net.team_branch_two')::uuid,'store_admin',null,'{}');

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.local'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  if public.can_edit_delegated_branch_team() or exists(select 1 from public.network_branch_team_managers()) then
    raise exception 'branch admin inherited network write authority or read the management roster';
  end if;
  begin
    perform public.save_delegated_branch_staff_permissions(current_setting('qa.net.team_local_staff')::uuid,'{"agenda_editar":true}');
    raise exception 'ordinary branch administrator changed a centralized team before a delegation';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_network_branch_team_delegation(current_setting('qa.net.branch')::uuid,current_setting('qa.net.local')::uuid,true);
    raise exception 'branch manager authorized themself';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_branch uuid:=current_setting('qa.net.branch')::uuid; v_manager uuid:=current_setting('qa.net.local')::uuid;
begin
  if not exists(select 1 from public.network_branch_team_managers(v_branch) where user_id=v_manager and not delegated) then
    raise exception 'network holder could not identify a branch manager';
  end if;
  begin
    perform public.set_network_branch_team_delegation(v_branch,current_setting('qa.net.team_local_staff')::uuid,true);
    raise exception 'staff was given branch administration directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_network_branch_team_delegation(current_setting('qa.net.other')::uuid,v_manager,true);
    raise exception 'delegate was authorized outside the source network';
  exception when insufficient_privilege then null;
  end;
  perform public.set_network_branch_team_delegation(v_branch,v_manager,true);
  perform public.set_network_branch_team_delegation(v_branch,v_manager,true);
  if not exists(select 1 from public.network_branch_team_managers(v_branch) where user_id=v_manager and delegated) then
    raise exception 'authorized delegation did not appear in network settings';
  end if;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.local'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_staff uuid:=current_setting('qa.net.team_local_staff')::uuid; v_key text;
begin
  if not public.can_edit_delegated_branch_team() then raise exception 'explicit local team delegation not recognized'; end if;
  foreach v_key in array array['financeiro_ler','caixa_lancar','propostas_aceite','produtos_editar','vendas_concluir'] loop
    begin
      perform public.save_delegated_branch_staff_permissions(v_staff,jsonb_build_object(v_key,true));
      raise exception 'delegated manager accepted protected capability %',v_key;
    exception when invalid_parameter_value then null;
    end;
  end loop;
  begin
    perform public.set_store_staff_permissions(v_staff,'{"financeiro":true}');
    raise exception 'legacy full permissions editor widened after the grant';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_delegated_branch_staff_permissions(current_setting('qa.net.team_other_staff')::uuid,'{"agenda_editar":true}');
    raise exception 'manager in this branch changed the staff of another branch';
  exception when insufficient_privilege then null;
  end;
  perform public.save_delegated_branch_staff_permissions(v_staff,'{"agenda_editar":true}');
  perform public.save_delegated_branch_staff_permissions(current_setting('qa.net.team_linked_staff')::uuid,'{"suporte_ler":false}');
end;
$$;
reset role;

do $$
begin
  if not exists(select 1 from public.user_memberships where user_id=current_setting('qa.net.team_local_staff')::uuid and active
    and staff_profile='vendedor' and staff_permissions='{"financeiro_ler":true,"propostas_aceite":false,"agenda_editar":true}'::jsonb)
    or not exists(select 1 from public.user_memberships where user_id=current_setting('qa.net.team_linked_staff')::uuid and active
      and staff_profile='caixa' and staff_permissions='{"suporte_ler":true}'::jsonb)
    or not exists(select 1 from public.store_branch_access where user_id=current_setting('qa.net.team_linked_staff')::uuid
      and store_id=current_setting('qa.net.branch')::uuid and staff_permissions='{"suporte_ler":false,"mensalidade_pagar":false}'::jsonb)
    or (select count(*) from public.audit_events where store_id=current_setting('qa.net.branch')::uuid and event_type='store.branch_staff_permissions_saved')<>2
    or (select count(*) from public.audit_events where store_id=current_setting('qa.net.branch')::uuid and event_type='store.branch_team_delegation_changed')<>1 then
    raise exception 'delegated edit changed other units, account state, profile, protected abilities or duplicated its audit';
  end if;
end;
$$;

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.team_branch_two'))::text,true);
set local role authenticated;
do $$
begin
  if public.can_edit_delegated_branch_team() then raise exception 'same login inherited the permission in a different branch'; end if;
end;
$$;
reset role;

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
select public.set_network_branch_team_delegation(current_setting('qa.net.branch')::uuid,current_setting('qa.net.local')::uuid,false);
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.local'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  if public.can_edit_delegated_branch_team() then raise exception 'revoked grant still appeared usable'; end if;
  begin
    perform public.save_delegated_branch_staff_permissions(current_setting('qa.net.team_local_staff')::uuid,'{"agenda_editar":false}');
    raise exception 'branch lead retained stale write permission';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
