-- Asaas may report the same payment more than once during its lifecycle (for example,
-- PAYMENT_CONFIRMED followed by PAYMENT_RECEIVED). Serialize events per remote payment
-- and avoid reopening a settled or already-reviewed obligation for that same payment.
create index if not exists provider_webhook_events_terminal_charge_idx
  on public.provider_webhook_events (provider, charge_id)
  where outcome in ('installment_paid', 'entry_paid', 'fee_paid', 'topup_paid', 'payoff_paid', 'agreement_installment_paid', 'bundle_paid', 'already_paid');

create or replace function public.record_provider_payment(p_provider text, p_event_id text, p_charge_id text, p_amount_cents bigint, p_paid_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_outcome text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_provider is distinct from 'asaas' or length(coalesce(p_event_id, '')) not between 1 and 200
    or length(coalesce(p_charge_id, '')) not between 1 and 120 or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_provider || ':' || p_charge_id, 0));

  insert into public.provider_webhook_events(provider, event_id, charge_id, amount_cents, provider_paid_at)
  values (p_provider, p_event_id, p_charge_id, p_amount_cents, coalesce(p_paid_at, now()))
  on conflict (provider, event_id) do nothing returning id into v_id;
  if v_id is null then
    select outcome into v_outcome from public.provider_webhook_events where provider = p_provider and event_id = p_event_id;
    return coalesce(v_outcome, 'duplicate');
  end if;

  if exists (
    select 1 from public.provider_webhook_events
    where provider = p_provider and charge_id = p_charge_id and event_id <> p_event_id
      and outcome in ('installment_paid', 'entry_paid', 'fee_paid', 'topup_paid', 'payoff_paid', 'agreement_installment_paid', 'bundle_paid', 'already_paid')
  ) then
    v_outcome := 'duplicate';
  else
    v_outcome := private.apply_bank_payment(p_charge_id, p_amount_cents, p_paid_at);
  end if;

  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_id;
  return v_outcome;
end $$;
revoke all on function public.record_provider_payment(text, text, text, bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.record_provider_payment(text, text, text, bigint, timestamptz) to service_role;
