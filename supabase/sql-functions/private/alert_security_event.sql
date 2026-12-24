CREATE OR REPLACE FUNCTION private.alert_security_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.notify_operator_admins(new.store_id, null, new.actor_id, 'sensitive.action', '/operador/seguranca',
    jsonb_build_object('action', new.event_type));
  return new;
end $$;
