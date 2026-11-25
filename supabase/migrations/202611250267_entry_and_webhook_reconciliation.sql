alter table public.sales
  add column entry_issue_status text check (entry_issue_status in ('created', 'failed', 'uncertain', 'not_configured')),
  add column entry_issue_attempted_at timestamptz;

create index sales_automatic_entry_queue_idx
  on public.sales (entry_issue_attempted_at asc nulls first, id)
  where status = 'active' and entry_status = 'pending' and entry_cents > 0
    and entry_charge_id is null and entry_pix_copy_paste is null;

create function private.needs_automatic_entry_charge(p_sale_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sales s
    join public.sale_contracts c on c.sale_id = s.id and c.status = 'accepted'
    where s.id = p_sale_id and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
      and s.entry_charge_id is null and s.entry_pix_copy_paste is null
      and (s.entry_charge_method is null or s.entry_charge_method = 'customer_pix')
      and not exists (select 1 from public.customer_requests r where r.sale_id = s.id and r.kind = 'comprovante' and r.status = 'open')
      and not exists (select 1 from public.pix_automatic_authorizations a where a.sale_id = s.id and a.status in ('created', 'active'))
      and not exists (
        select 1 from public.asaas_operations o where o.target_reference = 'pix-auto-entry:' || s.id::text
          and o.kind = 'authorization' and o.state in ('creating', 'created', 'uncertain')
      )
      and not exists (
        select 1 from public.asaas_operations o where o.target_reference = 'entry:' || s.id::text and o.kind = 'charge'
          and ((o.state = 'closed' and o.remote_id is not null)
            or (o.state in ('creating', 'uncertain', 'created') and
              split_part(o.operation_key, ':', 1) <> 'entrada-' || s.id::text || '-customer_pix-inicial'))
      )
  );
$$;
revoke all on function private.needs_automatic_entry_charge(uuid) from public, anon, authenticated;

alter function public.reserve_entry_payment(uuid, text) set schema private;
alter function private.reserve_entry_payment(uuid, text) rename to reserve_entry_payment_core;
revoke all on function private.reserve_entry_payment_core(uuid, text) from public, anon, authenticated, service_role;

create function public.reserve_entry_payment(p_sale_id uuid, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_key_prefix text := 'entrada-' || p_sale_id::text || '-' || p_method || '-';
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_method is null or p_method not in ('customer_pix', 'store_pix', 'card', 'pix_auto') then
    raise exception 'invalid entry method' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if found and v_sale.status = 'active' and v_sale.entry_status = 'pending' and exists (
    select 1 from public.asaas_operations o
    where o.kind = 'charge' and o.target_reference = 'entry:' || p_sale_id::text
      and o.state in ('creating', 'uncertain', 'created')
      and (o.remote_id is null or v_sale.entry_charge_id is distinct from 'asaas:' || o.environment || ':' || o.remote_id)
      and (p_method = 'pix_auto' or left(o.operation_key, length(v_key_prefix)) <> v_key_prefix)
  ) then
    return jsonb_build_object('charge_pending', true);
  end if;
  return private.reserve_entry_payment_core(p_sale_id, p_method);
end; $$;
revoke all on function public.reserve_entry_payment(uuid, text) from public, anon, authenticated;
grant execute on function public.reserve_entry_payment(uuid, text) to service_role;

create function public.automatic_entry_charges_to_issue()
returns table (sale_id uuid) language sql stable security definer set search_path = '' as $$
  select s.id from public.sales s
  where (select auth.role()) = 'service_role'
    and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
    and s.entry_charge_id is null and s.entry_pix_copy_paste is null
    and (s.entry_issue_attempted_at is null or s.entry_issue_attempted_at < now() - interval '15 minutes')
    and not exists (select 1 from public.sale_payment_creations p where p.sale_id = s.id and p.expires_at > now())
    and private.needs_automatic_entry_charge(s.id)
  order by s.entry_issue_attempted_at asc nulls first, s.id
  limit 3;
$$;
revoke all on function public.automatic_entry_charges_to_issue() from public, anon, authenticated;
grant execute on function public.automatic_entry_charges_to_issue() to service_role;

create function public.reserve_automatic_entry_payment(p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform 1 from public.sales where id = p_sale_id for update;
  if not found or not private.needs_automatic_entry_charge(p_sale_id) then
    return jsonb_build_object('unavailable', true);
  end if;
  return public.reserve_entry_payment(p_sale_id, 'customer_pix');
end; $$;
revoke all on function public.reserve_automatic_entry_payment(uuid) from public, anon, authenticated;
grant execute on function public.reserve_automatic_entry_payment(uuid) to service_role;

create function public.claim_initial_asaas_entry(p_store uuid, p_environment text, p_key text, p_reference text, p_hash text, p_amount bigint, p_external text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid := split_part(p_reference, ':', 2)::uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_reference is distinct from 'entry:' || v_sale_id::text then raise exception 'invalid entry reference' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_environment || ':charge:' || p_reference, 0));
  perform 1 from public.sales where id = v_sale_id for update;
  -- The webhook can close a remote charge without taking the sale lock.
  perform 1 from public.asaas_operations where kind = 'charge' and target_reference = p_reference for update;
  if not private.needs_automatic_entry_charge(v_sale_id) then return null; end if;
  return public.claim_asaas_operation(p_store, p_environment, 'charge', p_key, p_reference, p_hash, p_amount, 'PIX', p_external);
end; $$;
revoke all on function public.claim_initial_asaas_entry(uuid, text, text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.claim_initial_asaas_entry(uuid, text, text, text, text, bigint, text) to service_role;

create function public.record_automatic_entry_charge(p_sale_id uuid, p_outcome text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_outcome is null or p_outcome not in ('created', 'failed', 'uncertain', 'not_configured') then
    raise exception 'invalid entry issue outcome' using errcode = '22023';
  end if;
  update public.sales s set entry_issue_status = p_outcome, entry_issue_attempted_at = now()
  where s.id = p_sale_id and s.status = 'active' and s.entry_status = 'pending'
    and ((p_outcome = 'created' and s.entry_charge_id is not null)
      or (p_outcome <> 'created' and s.entry_charge_id is null and private.needs_automatic_entry_charge(s.id)));
end; $$;
revoke all on function public.record_automatic_entry_charge(uuid, text) from public, anon, authenticated;
grant execute on function public.record_automatic_entry_charge(uuid, text) to service_role;

create or replace function public.flag_payment_review(p_charge_id text, p_outcome text, p_amount_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_application uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select h.store_id, coalesce(installment_sale.application_id, entry_sale.application_id)
    into v_store, v_application
  from public.bank_charge_history h
  left join public.installments i on h.target_kind = 'installment' and i.id = h.target_id
  left join public.sales installment_sale on installment_sale.id = i.sale_id
  left join public.sales entry_sale on h.target_kind = 'entry' and entry_sale.id = h.target_id
  where h.charge_id = p_charge_id;
  if v_store is null then
    select o.store_id into v_store from public.asaas_operations o
    where o.environment = split_part(p_charge_id, ':', 2) and o.remote_id = split_part(p_charge_id, ':', 3)
      and o.kind = 'charge'
    order by o.created_at desc, o.id desc limit 1;
  end if;
  if v_store is not null then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_store, v_application, null, 'payment.needs_review',
      jsonb_build_object('charge_id', p_charge_id, 'outcome', left(p_outcome, 60), 'received_cents', p_amount_cents));
  end if;
end; $$;

-- The reconciliation event stores the remote ID with its provider and environment prefix.
alter table public.provider_webhook_events
  drop constraint provider_webhook_events_charge_id_check,
  add constraint provider_webhook_events_charge_id_check check (length(charge_id) <= 140);

create function public.record_asaas_payment_review(p_event_id text, p_charge_id text, p_outcome text, p_amount_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if length(coalesce(p_event_id, '')) not between 1 and 200
    or coalesce(p_charge_id, '') !~ '^asaas:(sandbox|production):[A-Za-z0-9_-]+$'
    or length(p_charge_id) > 140 or p_amount_cents is null or p_amount_cents <= 0
    or p_outcome is null or p_outcome not in ('asaas:PAYMENT_REFUNDED', 'asaas:PAYMENT_PARTIALLY_REFUNDED',
      'asaas:PAYMENT_REFUND_IN_PROGRESS', 'asaas:PAYMENT_DELETED', 'asaas:PAYMENT_RECEIVED_IN_CASH_UNDONE',
      'asaas:PAYMENT_CHARGEBACK_REQUESTED') then
    raise exception 'invalid Asaas review event' using errcode = '22023';
  end if;
  insert into public.provider_webhook_events(provider, event_id, charge_id, amount_cents, processed_at, outcome)
  values ('asaas', p_event_id, p_charge_id, p_amount_cents, now(), p_outcome)
  on conflict (provider, event_id) do nothing;
  if found then
    perform public.flag_payment_review(p_charge_id, p_outcome, p_amount_cents);
  end if;
end; $$;
revoke all on function public.record_asaas_payment_review(text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.record_asaas_payment_review(text, text, text, bigint) to service_role;

create or replace function private.reconciliation_items()
returns table (kind text, ref text, happened_at timestamptz, charge_id text, amount_cents bigint, outcome text, store_id uuid)
language sql stable security definer set search_path = '' as $$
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
      'amount_below_entry', 'fee_not_open', 'amount_below_fee', 'amount_below_topup', 'amount_below_payoff', 'payoff_installments_changed',
      'amount_below_bundle', 'bundle_installments_changed', 'amount_below_charge', 'contract_consent_missing')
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
$$;
revoke all on function private.reconciliation_items() from public, anon, authenticated;
