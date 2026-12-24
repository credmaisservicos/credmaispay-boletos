CREATE OR REPLACE FUNCTION private.record_manual_payment(p_kind text, p_id uuid, p_paid_on date, p_note text, p_received_cents bigint, p_reservation uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_claim public.sale_payment_creations;
  v_approval private.dual_approvals;
  v_snapshot jsonb;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation,p_kind,p_id,p_paid_on,p_received_cents) then
    raise exception 'write-off authorization required' using errcode='28000';
  end if;
  select * into v_claim from public.sale_payment_creations where reservation_id=p_reservation;
  if v_claim.writeoff_approval_id is not null then
    if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
    v_snapshot:=private.manual_payment_snapshot(v_claim,p_paid_on,p_received_cents,p_note);
    select * into v_approval from private.dual_approvals where id=v_claim.writeoff_approval_id
      and action='manual_payment' and object_id=p_id and approved_by=(select auth.uid()) and applied_at is null for update;
    if not found or v_approval.review_details is distinct from v_snapshot then
      raise exception 'approved receipt changed' using errcode='22023';
    end if;
  end if;
  case p_kind
    when 'installment' then perform private.mark_installment_paid_before_dual(p_id,p_paid_on,p_note,p_received_cents,p_reservation);
    when 'entry' then perform private.mark_entry_paid_before_dual(p_id,p_paid_on,p_note,p_reservation);
    when 'agreement_installment' then perform private.mark_agreement_installment_paid_before_dual(p_id,p_paid_on,p_note,p_received_cents,p_reservation);
    else raise exception 'invalid manual payment target' using errcode='22023';
  end case;
  if v_approval.id is not null then
    update private.dual_approvals set applied_at=now() where id=v_approval.id;
    insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
    values(v_approval.store_id,(v_snapshot->>'application_id')::uuid,(select auth.uid()),'finance.manual_payment_applied',
      jsonb_build_object('request_id',v_approval.id,'requested_by',v_approval.requested_by,'object_id',p_id,
        'kind',p_kind,'amount_cents',v_approval.amount_cents));
  end if;
end;
$$;
