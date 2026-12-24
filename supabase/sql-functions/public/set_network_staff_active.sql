CREATE OR REPLACE FUNCTION public.set_network_staff_active(p_user_id uuid, p_active boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_root uuid := private.network_root_id(); v_member public.user_memberships; v_state text;
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode = '42501'; end if;
  if v_root is null then raise exception 'network administrator required' using errcode = '42501'; end if;
  if p_user_id is null or p_active is null then raise exception 'invalid member selection' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('network-staff:' || p_user_id::text, 0));
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found or not private.network_staff_eligible(p_user_id, v_root) then
    raise exception 'member does not belong to network' using errcode = '42501';
  end if;
  if private.works_outside_network(p_user_id) then return 'outside'; end if;
  if p_active then
    if v_member.network_blocked_at is null then return case when v_member.active then 'ok' else 'unavailable' end; end if;
  elsif not v_member.active and v_member.network_staff_state is distinct from 'pending' then
    return case when v_member.network_blocked_at is not null then 'ok' else 'unavailable' end;
  end if;

  v_state := private.staff_state_after_account_status(p_user_id, v_member.network_staff_state, p_active);
  update public.user_memberships set active = p_active and v_state is null, network_staff_state = v_state,
    network_blocked_at = case when p_active then null else clock_timestamp() end
  where user_id = p_user_id;
  if not p_active then delete from auth.sessions where user_id = p_user_id; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_member.store_id, (select auth.uid()), 'store.member_status_changed', jsonb_build_object(
    'target_user_id', p_user_id, 'active', p_active and v_state is null, 'requested_active', p_active, 'by', 'network_admin'));
  return 'ok';
end;
$$;
