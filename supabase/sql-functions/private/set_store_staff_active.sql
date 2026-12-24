CREATE OR REPLACE FUNCTION private.set_store_staff_active(p_user_id uuid, p_active boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
