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
