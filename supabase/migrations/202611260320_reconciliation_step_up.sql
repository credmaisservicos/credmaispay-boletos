-- Require recent confirmation before resolving or reopening a reconciliation item.

create or replace function public.claim_asaas_webhook_retry(p_id uuid,p_environment text)
returns jsonb language plpgsql security definer set search_path='' as $$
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

create or replace function public.inspect_stuck_asaas_payout(p_payout_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  return private.stuck_payout_snapshot(p_payout_id);
end;
$$;

create or replace function public.request_reconciliation_link(p_id uuid,p_kind text,p_target uuid,p_reason text,p_evidence text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_event public.provider_webhook_events; v_target jsonb; v_request uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 or length(trim(coalesce(p_evidence,''))) not between 3 and 500 then
    raise exception 'reason and evidence required' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id for update;
  if not found or v_event.provider <> 'asaas' or v_event.outcome <> 'unknown_charge' or v_event.charge_id is null
    or v_event.amount_cents is null or exists (select 1 from public.bank_charge_history h where h.charge_id = v_event.charge_id)
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = p_id::text and r.reopened_at is null) then
    raise exception 'payment changed or not unknown' using errcode = '22023'; end if;
  v_target := private.reconciliation_target(p_kind,p_target);
  if v_event.amount_cents < (v_target->>'amount_cents')::bigint then raise exception 'amount below target' using errcode = '22023'; end if;
  insert into public.reconciliation_link_requests(event_id,actor_id,target_kind,target_id,target_snapshot,reason,evidence)
  values(p_id,(select auth.uid()),p_kind,p_target,v_target,trim(p_reason),trim(p_evidence)) returning id into v_request;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values((v_target->>'store_id')::uuid,(select auth.uid()),'reconciliation.link_requested',jsonb_build_object('request_id',v_request,'event_id',p_id,'kind',p_kind,'target_id',p_target));
  return jsonb_build_object('request_id',v_request,'charge_id',v_event.charge_id,'amount_cents',v_event.amount_cents,'reference',v_target->>'reference',
    'label',v_target->>'label','customer_name',v_target->>'customer_name','store_name',v_target->>'store_name','reason',trim(p_reason),'evidence',trim(p_evidence));
end $$;

create or replace function public.inspect_reconciliation_link(p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_request public.reconciliation_link_requests; v_event public.provider_webhook_events;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select * into v_request from public.reconciliation_link_requests where id = p_request and actor_id = (select auth.uid());
  if not found or v_request.completed_at is not null or v_request.expires_at <= now() then
    raise exception 'approval expired or missing' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = v_request.event_id;
  if v_event.outcome <> 'unknown_charge' then raise exception 'payment changed' using errcode = '22023'; end if;
  return jsonb_build_object('request_id',v_request.id,'charge_id',v_event.charge_id,'amount_cents',v_event.amount_cents,'reference',v_request.target_snapshot->>'reference');
end $$;

create or replace function public.record_external_reconciliation(p_kind text,p_ref text,p_expected_outcome text,p_resolution text,p_reason text,p_evidence text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_item record; v_review_kind text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_resolution is null or p_resolution not in ('external_refund','external_credit','external_adjustment','verified_no_movement')
    or length(trim(coalesce(p_reason,''))) not between 3 and 300 or length(trim(coalesce(p_evidence,''))) not between 3 and 500 then
    raise exception 'resolution reason and evidence required' using errcode = '22023'; end if;
  if p_kind = 'payout_event' then
    perform 1 from public.pending_payout_events where transfer_id = p_ref for update;
    v_review_kind := 'payout_event';
  elsif p_kind in ('unknown_charge','duplicate_payment','payment_problem') then
    perform 1 from public.provider_webhook_events where id::text = p_ref for update;
    v_review_kind := 'payment';
  else raise exception 'invalid kind' using errcode = '22023'; end if;
  select * into v_item from private.reconciliation_items() x where x.kind = p_kind and x.ref = p_ref;
  if not found or v_item.outcome is distinct from p_expected_outcome then raise exception 'item changed' using errcode = '22023'; end if;
  insert into public.reconciliation_reviews(kind,ref,note,reviewed_by,resolution_type,evidence,payment_outcome)
  values(v_review_kind,p_ref,trim(p_reason),(select auth.uid()),p_resolution,trim(p_evidence),v_item.outcome);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_item.store_id,(select auth.uid()),'reconciliation.external_recorded',jsonb_build_object('kind',p_kind,'ref',p_ref,
    'charge_id',v_item.charge_id,'amount_cents',v_item.amount_cents,'outcome',v_item.outcome,'resolution',p_resolution,
    'reason',trim(p_reason),'evidence',trim(p_evidence),'money_moved_by_system',false));
end $$;

create or replace function public.reprocess_reconciliation_payment(p_id uuid,p_expected_outcome text,p_reason text,p_evidence text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_event public.provider_webhook_events; v_outcome text; v_store uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 or length(trim(coalesce(p_evidence,''))) not between 3 and 500 then
    raise exception 'reason and evidence required' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id for update;
  if not found or v_event.provider <> 'asaas' or v_event.outcome is distinct from p_expected_outcome
    or v_event.outcome not in ('unknown_charge','amount_below_installment','amount_below_entry','amount_below_fee','amount_below_topup','amount_below_payoff','amount_below_bundle','amount_below_charge','installment_cancelled','entry_not_pending','fee_not_open','payoff_installments_changed','bundle_installments_changed','contract_consent_missing')
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = p_id::text and r.reopened_at is null) then
    raise exception 'payment changed or not reprocessable' using errcode = '22023'; end if;
  select h.store_id into v_store from public.bank_charge_history h where h.charge_id = v_event.charge_id;
  if not found then raise exception 'bank charge needs verified link' using errcode = '22023'; end if;
  v_outcome := private.apply_bank_payment(v_event.charge_id,v_event.amount_cents,coalesce(v_event.provider_paid_at,v_event.received_at));
  if v_outcome not in ('installment_paid','agreement_installment_paid','entry_paid','fee_paid','topup_paid','payoff_paid','bundle_paid') then
    raise exception 'payment still needs review' using errcode = '22023'; end if;
  update public.provider_webhook_events set outcome = v_outcome, processed_at = now() where id = p_id;
  insert into public.reconciliation_reviews(kind,ref,note,reviewed_by,resolution_type,evidence,payment_outcome)
  values('payment',p_id::text,trim(p_reason),(select auth.uid()),'reprocessed',trim(p_evidence),v_outcome);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,(select auth.uid()),'reconciliation.payment_reprocessed',jsonb_build_object('event_id',p_id,'charge_id',v_event.charge_id,
    'amount_cents',v_event.amount_cents,'previous_outcome',v_event.outcome,'outcome',v_outcome,'reason',trim(p_reason),'evidence',trim(p_evidence)));
  return v_outcome;
end $$;

create or replace function public.reopen_reconciliation_review(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.reconciliation_reviews;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.reconciliation_reviews where id = p_id for update;
  if not found or v_row.reopened_at is not null then raise exception 'review already reopened or missing' using errcode = '22023'; end if;
  update public.reconciliation_reviews set reopened_at = now(), reopened_by = (select auth.uid()), reopen_reason = trim(p_reason) where id = p_id;
  insert into public.audit_events(actor_id, event_type, details)
  values((select auth.uid()), 'reconciliation.reopened', jsonb_build_object('review_id', v_row.id, 'kind', v_row.kind,
    'ref', v_row.ref, 'previous_note', v_row.note, 'previous_reviewed_by', v_row.reviewed_by, 'previous_reviewed_at', v_row.created_at, 'reason', trim(p_reason)));
end $$;
