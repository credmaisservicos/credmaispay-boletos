CREATE OR REPLACE FUNCTION private.log_support_ticket_changes() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.support_ticket_events (ticket_id, store_id, event_type, operator_only)
  select new.id, new.store_id, changes.event_type, changes.internal
  from (values
    ('assigned', old.assignee_id is distinct from new.assignee_id, true),
    ('priority', old.priority is distinct from new.priority, true),
    ('category', old.category is distinct from new.category, false),
    ('paused', new.paused_until is not null and old.paused_until is distinct from new.paused_until, true),
    ('resumed', old.paused_until is not null and new.paused_until is null, true),
    ('closed', old.status <> 'closed' and new.status = 'closed', false),
    ('reopened', old.status = 'closed' and new.status <> 'closed', false),
    ('rated', old.rating is null and new.rating is not null, false)
  ) changes(event_type, did_change, internal)
  where changes.did_change;
  return new;
end$$;
