CREATE OR REPLACE FUNCTION public.save_delegated_branch_staff_permissions(p_user_id uuid, p_permissions jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
