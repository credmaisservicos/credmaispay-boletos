CREATE OR REPLACE FUNCTION public.finish_asaas_webhook_retry(p_id uuid, p_retry uuid, p_outcome text, p_resolved boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_actor uuid; v_event text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_outcome is null or p_outcome !~ '^[a-z_]{1,80}$' or p_resolved is null then return false; end if;
  update public.asaas_webhook_anomalies set retry_finished_at=now(),retry_outcome=p_outcome,
    resolved_at=case when p_resolved then now() end
  where id=p_id and retry_id=p_retry and retry_finished_at is null and resolved_at is null
  returning retry_started_by,event_id into v_actor,v_event;
  if not found then return false; end if;
  insert into public.audit_events(actor_id,event_type,details)
  values(v_actor,'asaas.webhook_reprocessed',jsonb_build_object('anomaly_id',p_id,'event_id',v_event,'outcome',p_outcome,'resolved',p_resolved));
  return true;
end;
$_$;
