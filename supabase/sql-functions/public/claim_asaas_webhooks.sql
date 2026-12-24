CREATE OR REPLACE FUNCTION public.claim_asaas_webhooks(p_environment text, p_limit integer DEFAULT 4) RETURNS TABLE(event_id text, lease_id uuid, event_type text, remote_id text, contract_id text, received_at timestamp with time zone, processed_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_now timestamptz:=clock_timestamp();
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  return query
    with heads as (
      select q.sequence_no from private.asaas_webhook_queue q
      where q.environment=p_environment and q.next_attempt_at<=v_now and (q.lease_until is null or q.lease_until<=v_now)
        and not exists (select from private.asaas_webhook_queue older where older.environment=q.environment
          and older.family=q.family and older.remote_id=q.remote_id and older.sequence_no<q.sequence_no)
      order by q.sequence_no limit greatest(1,least(coalesce(p_limit,4),10)) for update of q skip locked
    ), taken as (
      update private.asaas_webhook_queue q set lease_id=gen_random_uuid(),lease_until=v_now+interval '5 minutes',attempts=q.attempts+1
      from heads h where q.sequence_no=h.sequence_no returning q.*
    )
    select e.event_id,t.lease_id,e.event_type,e.remote_id,t.contract_id,e.received_at,e.processed_at
    from taken t join public.asaas_webhook_log e on e.event_id=t.event_id order by t.sequence_no;
end;
$$;
