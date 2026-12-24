CREATE OR REPLACE FUNCTION public.record_external_reconciliation(p_kind text, p_ref text, p_expected_outcome text, p_resolution text, p_reason text, p_evidence text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
