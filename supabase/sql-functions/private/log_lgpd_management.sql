CREATE OR REPLACE FUNCTION private.log_lgpd_management() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.created_at is distinct from old.created_at or new.due_on is distinct from old.due_on or new.created_by is distinct from old.created_by or new.source is distinct from old.source then raise exception 'original request metadata is immutable' using errcode = '22023'; end if;
  if (to_jsonb(new) - 'alerted_on') is not distinct from (to_jsonb(old) - 'alerted_on') then return new; end if;
  insert into public.admin_management_history(entity, entity_id, operation, reason, before_data, after_data, actor_id)
  values('lgpd', old.id::text, case when new.status = 'open' and old.status <> 'open' then 'reopened' when new.status <> old.status then 'resolved' else 'corrected' end,
    nullif(current_setting('app.admin_management_reason', true), ''), to_jsonb(old), to_jsonb(new), (select auth.uid()));
  return new;
end; $$;
