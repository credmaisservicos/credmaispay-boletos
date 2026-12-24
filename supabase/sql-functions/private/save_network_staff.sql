CREATE OR REPLACE FUNCTION private.save_network_staff(p_user_id uuid, p_grants jsonb, p_name text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
