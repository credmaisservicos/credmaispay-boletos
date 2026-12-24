CREATE OR REPLACE FUNCTION private.record_customer_request_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.response is not null and (new.response is distinct from old.response or new.responded_at is distinct from old.responded_at) then
    insert into public.customer_request_events(request_id,actor_kind,actor_id,event_type,body) values(new.id,'operator',new.responded_by,'answer',new.response);
  end if;
  if new.status is distinct from old.status and new.status in('closed','cancelled') then
    insert into public.customer_request_events(request_id,actor_kind,actor_id,event_type) values(new.id,case when new.status='cancelled' then 'customer' else 'operator' end,(select auth.uid()),new.status);
  elsif new.status='open' and old.status in('closed','answered','cancelled') then
    insert into public.customer_request_events(request_id,actor_kind,actor_id,event_type) values(new.id,case when (select private.is_operator()) then 'operator' else 'customer' end,(select auth.uid()),'reopened');
  end if;
  return new;
end $$;
