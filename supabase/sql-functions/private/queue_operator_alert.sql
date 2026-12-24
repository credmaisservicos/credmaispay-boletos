CREATE OR REPLACE FUNCTION private.queue_operator_alert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.event_type = 'application.submitted' and new.application_id is not null then
    insert into public.operator_whatsapp_alerts (store_id, application_id) values (new.store_id, new.application_id);
  end if;
  return new;
end;
$$;
