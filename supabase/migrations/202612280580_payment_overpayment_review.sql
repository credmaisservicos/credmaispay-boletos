-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: private.apply_bank_payment
CREATE OR REPLACE FUNCTION private.apply_bank_payment(p_charge_id text, p_amount_cents bigint, p_paid_at timestamp with time zone) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_installment public.installments;
  v_sale public.sales;
  v_fee public.store_fees;
  v_topup public.store_credit_topups;
  v_payoff_id uuid;
  v_bundle_id uuid;
  v_application_id uuid;
  v_outcome text;
  v_charge public.bank_charge_history;
  v_consent_sale_id uuid;
begin
  if p_charge_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;

  select * into v_charge from public.bank_charge_history where charge_id = p_charge_id;
  if v_charge.target_kind = 'fee_batch' then
    return private.settle_store_fee_batch(v_charge.target_id,p_charge_id,p_amount_cents,p_paid_at);
  end if;
  if p_amount_cents < v_charge.amount_cents then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_charge.store_id,null,'payment.amount_mismatch',jsonb_build_object('charge_id',p_charge_id,'target_kind',v_charge.target_kind,
      'target_id',v_charge.target_id,'expected_cents',v_charge.amount_cents,'received_cents',p_amount_cents));
    return case v_charge.target_kind when 'entry' then 'amount_below_entry' when 'fee' then 'amount_below_fee'
      when 'topup' then 'amount_below_topup' when 'payoff' then 'amount_below_payoff' when 'bundle' then 'amount_below_bundle' else 'amount_below_installment' end;
  end if;

  if v_charge.target_kind = 'entry' then
    v_consent_sale_id := v_charge.target_id;
  elsif v_charge.target_kind = 'installment' then
    select sale_id into v_consent_sale_id from public.installments where id = v_charge.target_id;
  elsif v_charge.target_kind = 'agreement_installment' then
    select a.sale_id into v_consent_sale_id from public.agreement_installments i
      join public.agreements a on a.id = i.agreement_id where i.id = v_charge.target_id;
  elsif v_charge.target_kind = 'payoff' then
    select sale_id into v_consent_sale_id from public.sale_payoffs where id = v_charge.target_id;
  elsif v_charge.target_kind = 'bundle' then
    select sale_id into v_consent_sale_id from public.installment_bundles where id = v_charge.target_id;
  end if;

  if v_consent_sale_id is not null then
    perform 1 from public.sales where id = v_consent_sale_id for update;
    if found and not private.sale_contract_payment_allowed(v_consent_sale_id) then
      return 'contract_consent_missing';
    end if;
  end if;

  select * into v_installment from public.installments where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'installment') for update;
  if found then
    select application_id into v_application_id from public.sales where id = v_installment.sale_id;
    if v_installment.status = 'paid' then
      v_outcome := 'already_paid';
    elsif v_installment.status = 'cancelled' or v_installment.agreement_id is not null
      or not exists (select 1 from public.sales s where s.id = v_installment.sale_id and s.status = 'active') then
      v_outcome := 'installment_cancelled';
    elsif p_amount_cents < v_installment.amount_cents then
      v_outcome := 'amount_below_installment';
      insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
      values (v_installment.store_id, v_application_id, null, 'payment.amount_mismatch',
        jsonb_build_object('installment_id', v_installment.id, 'expected_cents', v_installment.amount_cents, 'received_cents', p_amount_cents));
    else
      perform private.settle_installment(v_installment.id, p_paid_at, 'installment.paid', null, jsonb_build_object('method', 'bank'));
      -- Amount above the installment = late charges kept by CredMaisPay (the payout is unchanged).
      update public.installments set paid_amount_cents = p_amount_cents, late_charges_cents = greatest(p_amount_cents - v_installment.amount_cents, 0) where id = v_installment.id;
      v_outcome := 'installment_paid';
    end if;
  else
    select * into v_sale from public.sales where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'entry') for update;
    if found then
      if v_sale.entry_status = 'paid' then
        v_outcome := 'already_paid';
      elsif v_sale.entry_status <> 'pending' or v_sale.status <> 'active' then
        v_outcome := 'entry_not_pending';
      elsif p_amount_cents < v_sale.entry_cents then
        v_outcome := 'amount_below_entry';
        insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
        values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
          jsonb_build_object('sale_id', v_sale.id, 'expected_cents', v_sale.entry_cents, 'received_cents', p_amount_cents));
      elsif p_amount_cents > v_sale.entry_cents then
        v_outcome := 'amount_above_entry';
        insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
        values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
          jsonb_build_object('sale_id', v_sale.id, 'expected_cents', v_sale.entry_cents, 'received_cents', p_amount_cents));
      else
        perform private.settle_entry(v_sale.id, p_paid_at, 'entry.paid', null, jsonb_build_object('method', 'bank'));
        v_outcome := 'entry_paid';
      end if;
    else
      select * into v_fee from public.store_fees where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'fee') for update;
      if found then
        if v_fee.status = 'paid' then
          v_outcome := 'already_paid';
        elsif v_fee.status <> 'open' then
          v_outcome := 'fee_not_open';
        elsif v_fee.network_batch_id is not null then
          v_outcome := 'fee_settlement_while_grouped';
        elsif p_amount_cents < v_fee.amount_cents then
          v_outcome := 'amount_below_fee';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_fee.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('fee_id', v_fee.id, 'expected_cents', v_fee.amount_cents, 'received_cents', p_amount_cents));
        elsif p_amount_cents > v_fee.amount_cents then
          v_outcome := 'amount_above_fee';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_fee.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('fee_id', v_fee.id, 'expected_cents', v_fee.amount_cents, 'received_cents', p_amount_cents));
        else
          update public.store_fees set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_method = 'bank' where id = v_fee.id;
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_fee.store_id, null, 'fee.paid', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'method', 'bank'));
          v_outcome := 'fee_paid';
        end if;
      else
        select * into v_topup from public.store_credit_topups where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'topup') for update;
        if not found then
          select id into v_payoff_id from public.sale_payoffs where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'payoff');
          if v_payoff_id is null then
            -- Existing bundle, payoff and agreement settlement logic is retained.
            select id into v_bundle_id from public.installment_bundles where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'bundle');
            if v_bundle_id is null then
              v_outcome := coalesce(private.settle_agreement_installment_pix(p_charge_id, p_amount_cents, p_paid_at), 'unknown_charge');
            else
              v_outcome := private.settle_installment_bundle(v_bundle_id, p_amount_cents, p_paid_at);
            end if;
          else
            v_outcome := private.settle_sale_payoff(v_payoff_id, p_amount_cents, p_paid_at);
          end if;
        elsif v_topup.status = 'paid' then
          v_outcome := 'already_paid';
        elsif p_amount_cents < v_topup.amount_cents then
          v_outcome := 'amount_below_topup';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_topup.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('topup_id', v_topup.id, 'expected_cents', v_topup.amount_cents, 'received_cents', p_amount_cents));
        elsif p_amount_cents > v_topup.amount_cents then
          v_outcome := 'amount_above_topup';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_topup.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('topup_id', v_topup.id, 'expected_cents', v_topup.amount_cents, 'received_cents', p_amount_cents));
        else
          update public.store_credit_topups set status = 'paid', paid_at = coalesce(p_paid_at, now()) where id = v_topup.id;
          perform private.store_credit_move(v_topup.store_id, 'topup', v_topup.amount_cents, null, v_topup.id, null, null);
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_topup.store_id, null, 'bureau.topup_paid', jsonb_build_object('topup_id', v_topup.id, 'amount_cents', v_topup.amount_cents));
          v_outcome := 'topup_paid';
        end if;
      end if;
    end if;
  end if;

  return v_outcome;
end;
$$;
-- end function: private.apply_bank_payment

-- function: private.reconciliation_items_before_asaas_refunds
CREATE OR REPLACE FUNCTION private.reconciliation_items_before_asaas_refunds() RETURNS TABLE(kind text, ref text, happened_at timestamp with time zone, charge_id text, amount_cents bigint, outcome text, store_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when e.outcome = 'unknown_charge' then 'unknown_charge' when e.outcome = 'already_paid' then 'duplicate_payment' else 'payment_problem' end,
    e.id::text, e.received_at, e.charge_id, case when e.outcome like 'asaas:PAYMENT_%' then null else e.amount_cents end, e.outcome,
    coalesce(
      (select h.store_id from public.bank_charge_history h where h.charge_id = e.charge_id),
      (select i.store_id from public.installments i where i.provider_charge_id = e.charge_id limit 1),
      (select s.store_id from public.sales s where s.entry_charge_id = e.charge_id limit 1),
      (select f.store_id from public.store_fees f where f.charge_id = e.charge_id limit 1),
      (select t.store_id from public.store_credit_topups t where t.charge_id = e.charge_id limit 1),
      (select p.store_id from public.sale_payoffs p where p.charge_id = e.charge_id limit 1),
      (select b.store_id from public.installment_bundles b where b.charge_id = e.charge_id limit 1),
      (select o.store_id from public.asaas_operations o
        where e.provider = 'asaas' and o.environment = split_part(e.charge_id, ':', 2)
          and o.remote_id = split_part(e.charge_id, ':', 3) and o.kind = 'charge'
        order by o.created_at desc, o.id desc limit 1))
  from public.provider_webhook_events e
  where (e.outcome in ('unknown_charge', 'already_paid', 'installment_cancelled', 'amount_below_installment', 'entry_not_pending',
      'amount_below_entry', 'amount_above_entry', 'fee_not_open', 'amount_below_fee', 'amount_above_fee', 'amount_below_topup', 'amount_above_topup', 'amount_below_payoff', 'payoff_installments_changed',
      'amount_below_bundle', 'bundle_installments_changed', 'amount_below_charge', 'contract_consent_missing',
      'amount_mismatch_fee_batch', 'fee_batch_closed', 'fee_batch_members_changed', 'fee_settlement_while_grouped')
      or (e.provider = 'asaas' and e.outcome like 'asaas:PAYMENT_%'))
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = e.id::text and r.reopened_at is null)
  union all
  select 'payout_event', p.transfer_id, p.received_at, null, null, case when p.success then 'payout_completed' else coalesce(p.error_code, 'payout_failed') end, null
  from public.pending_payout_events p
  where p.received_at < now() - interval '1 hour'
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payout_event' and r.ref = p.transfer_id and r.reopened_at is null)
  union all
  select 'payout_stuck', p.id::text, p.processing_started_at, null, p.amount_cents, p.last_error_code, p.store_id
  from public.store_payouts p
  where p.status = 'processing' and p.processing_started_at < now() - interval '1 hour'
  union all
  select 'asaas_operation_uncertain', o.id::text, o.updated_at, null::text, o.amount_cents,
    'asaas_creation_pending_reconciliation', o.store_id
  from public.asaas_operations o
  where o.kind='charge' and o.state='uncertain' and o.remote_id is null
$$;
-- end function: private.reconciliation_items_before_asaas_refunds
