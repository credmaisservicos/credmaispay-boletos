CREATE OR REPLACE FUNCTION public.enqueue_asaas_webhook(p_environment text, p_event_id text, p_event_type text, p_remote_id text, p_contract_id text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_event public.asaas_webhook_log;
  v_family text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  v_family := case
    when left(p_event_type,8)='PAYMENT_' then 'payment'
    when left(p_event_type,9)='TRANSFER_' then 'transfer'
    when p_event_type like 'PIX\_AUTOMATIC\_RECURRING\_PAYMENT\_INSTRUCTION\_%' then 'instruction'
    when p_event_type like 'PIX\_AUTOMATIC\_RECURRING\_AUTHORIZATION\_%' then 'authorization'
  end;
  if p_environment is null or p_environment not in ('production','sandbox') or p_event_id is null
    or length(p_event_id) not between length(p_environment)+2 and 200 or split_part(p_event_id,':',1)<>p_environment
    or p_event_type is null or p_event_type !~ '^[A-Z][A-Z_0-9]{0,199}$' or v_family is null
    or p_remote_id is null or p_remote_id !~ '^[A-Za-z0-9_-]{1,120}$'
    or (p_contract_id is not null and (v_family<>'authorization' or p_contract_id !~ '^[A-Za-z0-9:_-]{1,100}$')) then
    raise exception 'invalid webhook metadata' using errcode='22023';
  end if;
  -- Keep the accepted order of events for each provider object with concurrent HTTP receipts.
  perform pg_advisory_xact_lock(hashtextextended('asaas-webhook:'||p_environment||':'||v_family||':'||p_remote_id,0));
  insert into public.asaas_webhook_log(event_id,event_type,remote_id,received_at,queued_at)
  values (p_event_id,p_event_type,p_remote_id,clock_timestamp(),clock_timestamp()) on conflict (event_id) do nothing;
  select * into v_event from public.asaas_webhook_log where event_id=p_event_id;
  if v_event.event_type<>p_event_type or v_event.remote_id<>p_remote_id then
    insert into public.asaas_webhook_anomalies(event_id,recorded_event_type,recorded_remote_id,received_event_type,received_remote_id,reason)
    values (p_event_id,v_event.event_type,v_event.remote_id,p_event_type,p_remote_id,'event_id_payload_mismatch')
    on conflict (event_id,received_event_type,received_remote_id,reason) do nothing;
    return 'event_mismatch_review';
  end if;
  if v_event.processed_at is not null then return 'duplicate'; end if;
  update public.asaas_webhook_log set queued_at=clock_timestamp() where event_id=p_event_id and queued_at is null;
  insert into private.asaas_webhook_queue(event_id,environment,family,remote_id,contract_id)
  values (p_event_id,p_environment,v_family,p_remote_id,p_contract_id) on conflict (event_id) do nothing;
  return 'queued';
end;
$_$;
