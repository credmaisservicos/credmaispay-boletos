CREATE OR REPLACE FUNCTION public.end_network_staff_sessions(p_user_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_root uuid := private.network_root_id(); v_store uuid; v_count integer;
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode = '42501'; end if;
  if v_root is null or not (private.network_staff_eligible(p_user_id, v_root) or private.is_network_branch_manager(p_user_id)) then
    raise exception 'member does not belong to network' using errcode = '42501';
  end if;
  if private.works_outside_network(p_user_id) then return 'outside'; end if;
  select m.store_id into v_store from public.user_memberships m where m.user_id = p_user_id;
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics v_count = row_count;
  insert into public.security_events (actor_id, event_type, store_id, target_user_id, details)
  values ((select auth.uid()), 'sessions.ended', v_store, p_user_id, jsonb_build_object('sessions', v_count, 'by', 'network_admin'));
  return 'ok';
end;
$$;
