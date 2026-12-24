CREATE OR REPLACE FUNCTION private.accept_network_staff_invite() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid;
begin
  update public.user_memberships m set active = true, network_staff_state = null
  where m.user_id = new.id and m.role = 'store_staff' and m.network_staff_state = 'pending'
  returning m.store_id into v_store;
  if found then
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_store, new.id, 'store.network_staff_invite_accepted', jsonb_build_object('target_user_id', new.id));
  end if;
  return new;
end;
$$;
