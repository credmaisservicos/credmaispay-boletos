CREATE OR REPLACE FUNCTION public.set_network_branch_team_delegation(p_store_id uuid, p_user_id uuid, p_enabled boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
