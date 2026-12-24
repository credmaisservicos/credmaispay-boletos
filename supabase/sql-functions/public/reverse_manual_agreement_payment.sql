CREATE OR REPLACE FUNCTION public.reverse_manual_agreement_payment(p_id uuid, p_paid_at timestamp with time zone, p_version bigint, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_item public.agreement_installments; v_agreement public.agreements; v_sale public.sales; v_payout public.store_payouts;
  v_receipt public.payment_receipts; v_cancelled jsonb := '[]'::jsonb; v_expired_receipts jsonb := '[]'::jsonb;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found or v_item.status <> 'paid' or v_item.paid_at is distinct from p_paid_at or v_item.payment_version is distinct from p_version then raise exception 'payment changed or not paid' using errcode = '22023'; end if;
  if v_item.paid_method is distinct from 'manual' then raise exception 'only a manual payment can be reversed' using errcode = '22023'; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id for update;
  select * into v_sale from public.sales where id = v_agreement.sale_id for update;
  if v_agreement.status not in ('active', 'completed') or v_sale.status <> 'active' then raise exception 'agreement or sale not active' using errcode = '22023'; end if;
  -- A Pix received after a manual mark returns already_paid, leaving paid_method manual. Even an
  -- expired charge can have an unreported settlement; a generic local reversal cannot prove absence.
  if v_item.pix_charge_id is not null or v_item.pix_copy_paste is not null
    or exists (select 1 from public.audit_events e where e.event_type in ('agreement.installment_pix_created', 'agreement.installment_paid')
      and e.details->>'agreement_id' = v_item.agreement_id::text and e.details->>'installment_number' = v_item.number::text
      and (e.event_type = 'agreement.installment_pix_created' or e.details->>'method' = 'bank'))
    or exists (select 1 from public.provider_webhook_events e where e.charge_id = v_item.pix_charge_id) then
    raise exception 'bank payment evidence or issued Pix requires reconciliation' using errcode = '22023';
  end if;
  -- The worker commits its claim before HTTP. Its row lock serializes with us: expire unclaimed
  -- receipts, but refuse an uncertain/in-flight send rather than confirming a reversal then sending.
  for v_receipt in select * from public.payment_receipts where agreement_installment_id = p_id order by id for update loop
    if v_receipt.status = 'sending' or (v_receipt.status = 'failed' and v_receipt.last_error_code = 'delivery_result_unknown') then
      raise exception 'receipt delivery in progress or unknown' using errcode = '22023';
    end if;
    if v_receipt.status = 'pending' then
      update public.payment_receipts set status = 'expired', last_error_code = 'payment_reversed' where id = v_receipt.id;
      v_expired_receipts := v_expired_receipts || to_jsonb(v_receipt.id);
    end if;
  end loop;
  for v_payout in select * from public.store_payouts where agreement_installment_id = p_id and status <> 'cancelled' for update loop
    if v_payout.status not in ('pending', 'failed') or v_payout.attempts > 0 or v_payout.provider_transfer_id is not null then raise exception 'payout already sent to the bank' using errcode = '22023'; end if;
    update public.store_payouts set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), cancel_reason = trim(p_reason) where id = v_payout.id;
    v_cancelled := v_cancelled || to_jsonb(v_payout);
  end loop;
  update public.agreement_installments set status = 'open', paid_at = null, paid_amount_cents = null, paid_method = null, late_charges_cents = 0 where id = p_id;
  update public.agreements set status = 'active' where id = v_agreement.id;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_item.store_id, v_sale.application_id, (select auth.uid()), 'agreement.payment_reversed',
    jsonb_build_object('agreement_id', v_agreement.id, 'installment_id', p_id, 'previous', to_jsonb(v_item), 'cancelled_payouts', v_cancelled,
      'expired_receipt_ids', v_expired_receipts, 'reason', trim(p_reason)));
end $$;
