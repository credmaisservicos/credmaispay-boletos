CREATE OR REPLACE FUNCTION private.track_support_response_wait() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.status<>'open' then
    new.response_waiting_since:=null;
  elsif tg_op='UPDATE' and old.status='open' then
    new.response_waiting_since:=coalesce(old.response_waiting_since,old.last_message_at);
  else
    new.response_waiting_since:=greatest(now(),new.last_message_at);
  end if;
  return new;
end;
$$;
