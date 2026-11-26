alter table public.asaas_webhook_anomalies
  add column retry_id uuid,
  add column retry_started_at timestamptz,
  add column retry_started_by uuid references auth.users(id),
  add column retry_finished_at timestamptz,
  add column retry_outcome text,
  add column resolved_at timestamptz;

create index asaas_webhook_anomalies_pending_idx on public.asaas_webhook_anomalies(created_at desc,id)
  where resolved_at is null;
drop policy asaas_webhook_anomalies_operator_read on public.asaas_webhook_anomalies;
create policy asaas_webhook_anomalies_finance_read on public.asaas_webhook_anomalies for select to authenticated
  using ((select private.operator_can('finance')));

create function public.claim_asaas_webhook_retry(p_id uuid,p_environment text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_anomaly public.asaas_webhook_anomalies;
  v_event public.asaas_webhook_log;
  v_retry uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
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
revoke all on function public.claim_asaas_webhook_retry(uuid,text) from public,anon;
grant execute on function public.claim_asaas_webhook_retry(uuid,text) to authenticated;

create function public.finish_asaas_webhook_retry(p_id uuid,p_retry uuid,p_outcome text,p_resolved boolean)
returns boolean language plpgsql security definer set search_path='' as $$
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
$$;
revoke all on function public.finish_asaas_webhook_retry(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.finish_asaas_webhook_retry(uuid,uuid,text,boolean) to service_role;
