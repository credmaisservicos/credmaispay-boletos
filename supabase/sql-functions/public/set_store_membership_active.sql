CREATE OR REPLACE FUNCTION public.set_store_membership_active(p_user_id uuid, p_active boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
