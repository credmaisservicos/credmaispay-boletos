CREATE OR REPLACE FUNCTION public.end_user_sessions(p_user_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
