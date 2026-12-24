CREATE OR REPLACE FUNCTION public.claim_asaas_webhook_retry(p_id uuid, p_environment text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_anomaly public.asaas_webhook_anomalies;
  v_event public.asaas_webhook_log;
  v_retry uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_environment is null or p_environment not in ('sandbox','production') then return null; end if;
  select * into v_anomaly from public.asaas_webhook_anomalies where id=p_id and resolved_at is null;
  if not found or split_part(v_anomaly.event_id,':',1)<>p_environment then return null; end if;
  select * into v_event from public.asaas_webhook_log where event_id=v_anomaly.event_id for update;
  if not found or v_event.processed_at is null or v_event.event_type<>v_anomaly.recorded_event_type
    or v_event.remote_id<>v_anomaly.recorded_remote_id then return null; end if;
  if exists(select 1 from public.asaas_webhook_anomalies a where a.event_id=v_event.event_id
    and a.retry_id is not null and a.retry_finished_at is null and a.retry_started_at>now()-interval '5 minutes') then return null; end if;
  update public.asaas_webhook_anomalies set retry_id=gen_random_uuid(),retry_started_at=now(),retry_started_by=(select auth.uid()),retry_finished_at=null,retry_outcome=null
  where id=p_id and resolved_at is null returning retry_id into v_retry;
  if v_retry is null then return null; end if;
  return jsonb_build_object('retry_id',v_retry,'event_id',v_event.event_id,'event_type',v_event.event_type,
    'remote_id',v_event.remote_id,'processed_at',v_event.processed_at,'received_at',v_event.received_at);
end;
$$;
