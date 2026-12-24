CREATE OR REPLACE FUNCTION public.finish_asaas_webhook(p_event_id text, p_lease_id uuid, p_outcome text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_attempts integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select q.attempts into v_attempts from private.asaas_webhook_queue q where q.event_id=p_event_id and q.lease_id=p_lease_id
    and q.lease_until>clock_timestamp() for update;
  if not found then return false; end if;
  if p_outcome is null then
    update private.asaas_webhook_queue q set lease_id=null,lease_until=null,
      next_attempt_at=clock_timestamp()+make_interval(secs=>15*least(v_attempts,20)) where q.event_id=p_event_id;
  else
    if length(p_outcome) not between 1 and 200 then raise exception 'invalid webhook outcome' using errcode='22023'; end if;
    update public.asaas_webhook_log e set outcome=p_outcome,processed_at=clock_timestamp() where e.event_id=p_event_id and e.processed_at is null;
    delete from private.asaas_webhook_queue q where q.event_id=p_event_id;
  end if;
  return true;
end;
$$;
