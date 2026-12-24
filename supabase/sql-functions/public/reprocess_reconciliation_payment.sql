CREATE OR REPLACE FUNCTION public.reprocess_reconciliation_payment(p_id uuid, p_expected_outcome text, p_reason text, p_evidence text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
