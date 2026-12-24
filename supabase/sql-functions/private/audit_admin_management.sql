CREATE OR REPLACE FUNCTION private.audit_admin_management() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.audit_events(actor_id, event_type, details) values(new.actor_id, 'management.' || new.entity || '.' || new.operation,
    jsonb_build_object('entity_id', new.entity_id, 'history_id', new.id, 'reason', new.reason));
  return new;
end; $$;
