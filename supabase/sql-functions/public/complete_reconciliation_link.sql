CREATE OR REPLACE FUNCTION public.complete_reconciliation_link(p_request uuid, p_charge_id text, p_amount_cents bigint, p_reference text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_request public.reconciliation_link_requests; v_event public.provider_webhook_events; v_target jsonb; v_outcome text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_request from public.reconciliation_link_requests where id = p_request for update;
  if not found or v_request.completed_at is not null or v_request.expires_at <= now()
    or not exists (select 1 from public.user_memberships m where m.user_id = v_request.actor_id and m.active and m.role = 'operator' and coalesce(m.operator_role,'admin') in ('admin','finance')) then
    raise exception 'approval expired or permission changed' using errcode = '42501'; end if;
  select * into v_event from public.provider_webhook_events where id = v_request.event_id for update;
  if v_event.outcome <> 'unknown_charge' or v_event.charge_id is distinct from p_charge_id
    or v_event.amount_cents is distinct from p_amount_cents or p_reference is distinct from v_request.target_snapshot->>'reference'
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = v_event.id::text and r.reopened_at is null) then
    raise exception 'payment changed or bank proof differs' using errcode = '22023'; end if;
  v_target := private.reconciliation_target(v_request.target_kind,v_request.target_id);
  if v_target is distinct from v_request.target_snapshot then raise exception 'target changed' using errcode = '22023'; end if;
  perform private.remember_bank_charge(p_charge_id,v_request.target_kind,v_request.target_id,(v_target->>'store_id')::uuid,p_amount_cents,null);
  v_outcome := private.apply_bank_payment(p_charge_id,p_amount_cents,coalesce(v_event.provider_paid_at,v_event.received_at));
  if v_outcome not in ('installment_paid','agreement_installment_paid','entry_paid','fee_paid','topup_paid') then
    raise exception 'payment could not be settled' using errcode = '22023'; end if;
  update public.provider_webhook_events set outcome = v_outcome, processed_at = now() where id = v_event.id;
  update public.reconciliation_link_requests set completed_at = now() where id = p_request;
  insert into public.reconciliation_reviews(kind,ref,note,reviewed_by,resolution_type,evidence,payment_outcome)
  values('payment',v_event.id::text,v_request.reason,v_request.actor_id,'linked',v_request.evidence,v_outcome);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values((v_target->>'store_id')::uuid,v_request.actor_id,'reconciliation.payment_linked',jsonb_build_object('event_id',v_event.id,'charge_id',p_charge_id,
    'amount_cents',p_amount_cents,'previous_outcome',v_event.outcome,'outcome',v_outcome,'target_kind',v_request.target_kind,'target_id',v_request.target_id,
    'bank_reference',p_reference,'bank_paid_verified',true,'reason',v_request.reason,'evidence',v_request.evidence));
  return v_outcome;
end $$;
