CREATE OR REPLACE FUNCTION public.reopen_asaas_refunded_installment(p_id uuid, p_refunded_cents bigint, p_reason text DEFAULT NULL::text, p_request_id uuid DEFAULT NULL::uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_event public.provider_webhook_events;
  v_payment public.provider_webhook_events;
  v_charge public.bank_charge_history;
  v_sale public.sales;
  v_item public.installments;
  v_approval private.dual_approvals;
  v_applied bigint;
  v_balance bigint;
  v_reason text:=trim(coalesce(p_reason,''));
  v_reviewer_reason text;
  v_review text;
  v_snapshot jsonb;
  v_original jsonb;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select * into v_event from public.provider_webhook_events where id=p_id and provider='asaas'
    and outcome in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED');
  if not found then return 'unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended('asaas:'||v_event.charge_id,0));
  select * into v_event from public.provider_webhook_events where id=p_id for update;
  if v_event.asaas_refunded_cents is null or v_event.asaas_refunded_cents is distinct from p_refunded_cents then
    return 'amount_unconfirmed';
  end if;
  if exists(select 1 from public.provider_webhook_events e where e.provider='asaas' and e.charge_id=v_event.charge_id
    and e.asaas_refunded_cents>v_event.asaas_refunded_cents) then return 'changed'; end if;
  if exists(select 1 from public.reconciliation_reviews r where r.kind='payment' and r.ref=p_id::text and r.reopened_at is null) then
    return 'changed';
  end if;
  select * into v_charge from public.bank_charge_history where charge_id=v_event.charge_id and target_kind='installment';
  if not found then return 'unavailable'; end if;
  select s.* into v_sale from public.sales s join public.installments i on i.sale_id=s.id where i.id=v_charge.target_id for update of s;
  if not found or v_sale.status<>'active' or v_sale.payout_model<>'advance'
    or not private.sale_contract_payment_allowed(v_sale.id)
    or v_sale.cancellation_pending_at>now()-interval '10 minutes' then return 'unavailable'; end if;
  select * into v_item from public.installments where id=v_charge.target_id for update;
  if not found or v_item.store_id<>v_charge.store_id or v_item.agreement_id is not null
    or v_item.status='cancelled' or v_item.written_off_at is not null or private.customer_payment_proof_pending(v_sale.id)
    or exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id and c.expires_at>now())
    or exists(select 1 from public.sale_payoffs p where p.sale_id=v_sale.id and p.status='open')
    or exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open' and v_item.id=any(b.installment_ids))
    or exists(select 1 from public.pix_automatic_authorizations a where a.sale_id=v_sale.id and a.status in ('created','active'))
    or exists(select 1 from public.asaas_operations o where o.kind='charge' and o.target_reference='installment:'||v_item.id::text
      and o.state in ('creating','created','uncertain')
      and ('asaas:'||o.environment||':'||o.remote_id is distinct from v_event.charge_id or o.state<>'created')) then
    return 'unavailable';
  end if;
  perform 1 from public.payment_receipts r where r.installment_id=v_item.id and r.status in ('pending','sending') order by r.id for update;
  if exists(select 1 from public.payment_receipts r where r.installment_id=v_item.id and r.status='sending') then return 'unavailable'; end if;

  select * into v_payment from public.provider_webhook_events e
  where e.provider='asaas' and e.charge_id=v_event.charge_id and e.outcome='installment_paid' order by e.received_at,e.id limit 1;
  if not found or v_payment.amount_cents<>v_event.amount_cents or v_payment.provider_paid_at is null
    or exists(select 1 from public.provider_webhook_events e where e.provider='asaas' and e.charge_id=v_event.charge_id
      and e.outcome='installment_paid' and e.id<>v_payment.id) then return 'amount_unconfirmed'; end if;
  select coalesce(max(r.total_refunded_cents),0) into v_applied from private.asaas_installment_refunds r where r.payment_event_id=v_payment.id;
  if v_applied>=v_event.asaas_refunded_cents then return 'changed'; end if;

  if v_applied=0 then
    if v_item.status<>'paid' or v_item.paid_method is distinct from 'bank'
      or v_item.provider_charge_id is distinct from v_event.charge_id
      or v_item.paid_at is distinct from v_payment.provider_paid_at
      or v_item.paid_amount_cents is distinct from v_payment.amount_cents then return 'amount_unconfirmed'; end if;
    if v_event.asaas_refunded_cents<v_payment.amount_cents and v_payment.amount_cents<>v_item.amount_cents then
      return 'allocation_unconfirmed';
    end if;
    v_balance:=least(v_event.asaas_refunded_cents,v_item.amount_cents);
    v_original:=jsonb_build_object('amount_cents',v_item.amount_cents,'paid_amount_cents',v_item.paid_amount_cents,
      'late_charges_cents',v_item.late_charges_cents,'paid_at',v_item.paid_at,'paid_method',v_item.paid_method,
      'status',v_item.status,'charge_id',v_item.provider_charge_id);
  else
    if v_item.status not in ('scheduled','overdue') or v_item.provider_charge_id is not null or v_item.amount_cents<>v_applied
      or (select r.payment_event_id from private.asaas_installment_refunds r where r.installment_id=v_item.id
        order by r.created_at desc,r.refund_event_id desc limit 1) is distinct from v_payment.id then return 'unavailable'; end if;
    v_balance:=v_event.asaas_refunded_cents;
  end if;
  if p_request_id is not null then
    if length(v_reason) not between 3 and 300 then raise exception 'reviewer reason required' using errcode='22023'; end if;
    v_reviewer_reason:=v_reason;
    select * into v_approval from private.dual_approvals where id=p_request_id and action='asaas_installment_refund'
      and object_id=p_id and approved_at is null and invalidated_at is null;
    if not found then return 'changed'; end if;
    v_reason:=v_approval.review_details->>'reason';
  end if;
  if length(v_reason) not between 3 and 300 then raise exception 'reason required' using errcode='22023'; end if;
  v_snapshot:=jsonb_build_object('reason',v_reason,'payment_event_id',v_payment.id,'charge_id',v_event.charge_id,
    'installment_id',v_item.id,'before_cents',v_item.amount_cents,'before_status',v_item.status,
    'due_on',v_item.due_on,'late_fee_bps',v_sale.late_fee_bps,'late_interest_monthly_bps',v_sale.late_interest_monthly_bps,
    'previously_refunded_cents',v_applied,'total_refunded_cents',v_event.asaas_refunded_cents,'balance_cents',v_balance);
  v_review:=private.review_dual_approval('asaas_installment_refund',p_id,v_item.store_id,v_balance,v_snapshot,p_request_id);
  if v_review<>'approved' then return v_review; end if;

  insert into private.asaas_installment_refunds(refund_event_id,payment_event_id,installment_id,approval_id,
    total_refunded_cents,refund_cents,reopened_cents,original_settlement)
  values(p_id,v_payment.id,v_item.id,p_request_id,v_event.asaas_refunded_cents,v_event.asaas_refunded_cents-v_applied,v_balance,v_original);
  update public.asaas_operations o set state='closed',updated_at=now()
  where o.kind='charge' and o.target_reference='installment:'||v_item.id::text and o.state='created'
    and 'asaas:'||o.environment||':'||o.remote_id=v_event.charge_id;
  update public.installments set contract_amount_cents=coalesce(v_item.contract_amount_cents,v_item.amount_cents),
    amount_cents=v_balance,status=case when due_on<v_today then 'overdue' else 'scheduled' end,
    paid_at=null,paid_amount_cents=null,late_charges_cents=0,paid_method=null,provider_charge_id=null,
    boleto_url=null,digitable_line=null,pix_copy_paste=null,pix_expires_at=null,issued_at=null
  where id=v_item.id;
  update public.notification_jobs set status='scheduled',updated_at=now()
  where installment_id=v_item.id and status='cancelled' and scheduled_on>=v_today;
  update public.payment_receipts set status='expired' where installment_id=v_item.id and status='pending';

  insert into public.reconciliation_reviews(kind,ref,note,reviewed_by,resolution_type,evidence,payment_outcome)
  values('payment',p_id::text,v_reason,(select auth.uid()),'installment_reopened',v_event.charge_id,v_event.outcome);
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_item.store_id,v_sale.application_id,(select auth.uid()),'installment.asaas_refund_reopened',
    v_snapshot||jsonb_build_object('request_id',p_request_id,'refund_event_id',p_id,'original_settlement',v_original,
      'requested_by',v_approval.requested_by,'reviewer_reason',v_reviewer_reason,'installment_number',v_item.installment_number));
  return 'approved';
end;
$$;
