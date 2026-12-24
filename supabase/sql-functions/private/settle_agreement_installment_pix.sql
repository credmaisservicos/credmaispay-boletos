CREATE OR REPLACE FUNCTION private.settle_agreement_installment_pix(p_charge_id text, p_amount_cents bigint, p_paid_at timestamp with time zone) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_item public.agreement_installments;
  v_agreement public.agreements;
  v_application_id uuid;
  v_before bigint;
  v_share bigint;
begin
  select * into v_item from public.agreement_installments where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'agreement_installment') for update;
  if not found then return null; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id for update;
  select application_id into v_application_id from public.sales where id = v_agreement.sale_id;
  if v_item.status = 'paid' then return 'already_paid'; end if;
  if v_item.status <> 'open' or v_agreement.status <> 'active'
    or not exists (select 1 from public.sales s where s.id = v_agreement.sale_id and s.status = 'active') then return 'installment_cancelled'; end if;
  if p_amount_cents < v_item.amount_cents then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_item.store_id, v_application_id, null, 'payment.amount_mismatch',
      jsonb_build_object('agreement_installment_id', v_item.id, 'expected_cents', v_item.amount_cents, 'received_cents', p_amount_cents));
    return 'amount_below_installment';
  end if;
  update public.agreement_installments
  set status = 'paid', paid_method = 'bank', payment_version = payment_version + 1,
      paid_at = coalesce(p_paid_at, now()), paid_amount_cents = p_amount_cents, late_charges_cents = p_amount_cents - v_item.amount_cents
  where id = v_item.id;
  select coalesce(sum(amount_cents), 0) into v_before from public.agreement_installments where agreement_id = v_agreement.id and number < v_item.number;
  v_share := floor(v_agreement.store_share_cents::numeric * (v_before + v_item.amount_cents) / v_agreement.total_cents)::bigint
    - floor(v_agreement.store_share_cents::numeric * v_before / v_agreement.total_cents)::bigint;
  if v_share > 0 then
    insert into public.store_payouts (store_id, sale_id, agreement_installment_id, source, amount_cents, gross_cents, commission_cents)
    values (v_agreement.store_id, v_agreement.sale_id, v_item.id, 'agreement', v_share, v_item.amount_cents, 0)
    on conflict do nothing;
  end if;
  if not exists (select 1 from public.agreement_installments where agreement_id = v_agreement.id and status = 'open') then
    update public.agreements set status = 'completed' where id = v_agreement.id;
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_agreement.store_id, v_application_id, null, 'agreement.installment_paid',
    jsonb_build_object('agreement_id', v_agreement.id, 'installment_number', v_item.number, 'received_cents', p_amount_cents,
      'payout_cents', v_share, 'method', 'bank', 'charge_id', p_charge_id));
  return 'agreement_installment_paid';
end;
$$;
