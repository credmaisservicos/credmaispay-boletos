-- Fixes from the 2026-10-31 audit (money rules, security, billing edge cases).

-- 1. Approval/sale dates in Brazil time and monthly due dates that actually work -----------------
--    (the old monthly expression added an integer to a timestamp and failed for every monthly sale).
create or replace function public.review_application(
  p_application_id uuid,
  p_action text,
  p_reason text default null,
  p_approved_sale_amount_cents bigint default null,
  p_approved_entry_cents bigint default null,
  p_approved_installment_count integer default null,
  p_approved_addon_rate_bps integer default 0,
  p_valid_until date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_status text;
  v_total_installments_cents bigint;
  v_installment_cents bigint;
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_action not in ('approved', 'rejected', 'needs_information') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;
  if p_action in ('rejected', 'needs_information') and length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  if p_action = 'approved' and (
    coalesce(p_approved_sale_amount_cents, 0) <= 0
    or coalesce(p_approved_entry_cents, -1) < 0
    or coalesce(p_approved_entry_cents, 0) >= coalesce(p_approved_sale_amount_cents, 0)
    or coalesce(p_approved_installment_count, 0) not between 1 and 48
    or coalesce(p_approved_addon_rate_bps, -1) not between 0 and 10000
    or p_valid_until is null or p_valid_until < (now() at time zone 'America/Sao_Paulo')::date
  ) then
    raise exception 'approved terms are incomplete or invalid' using errcode = '22023';
  end if;

  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status not in ('submitted', 'in_review') then
    raise exception 'application cannot be reviewed from current status' using errcode = '22023';
  end if;
  if p_action = 'approved' and p_approved_sale_amount_cents > v_application.proposed_sale_amount_cents then
    raise exception 'approved sale amount cannot exceed the proposal' using errcode = '22023';
  end if;
  if p_action = 'approved' then
    v_total_installments_cents := (p_approved_sale_amount_cents - p_approved_entry_cents)
      + p_approved_installment_count::bigint
        * round(p_approved_sale_amount_cents::numeric * p_approved_addon_rate_bps / 10000)::bigint;
    v_installment_cents := ceil(v_total_installments_cents::numeric / p_approved_installment_count)::bigint;
  end if;

  v_status := case p_action
    when 'approved' then 'approved'
    when 'rejected' then 'rejected'
    else 'needs_information'
  end;
  insert into public.application_decisions (
    store_id, application_id, operator_id, action, reason, approved_sale_amount_cents,
    approved_entry_cents, approved_installment_count, approved_installment_cents,
    approved_payment_frequency, approved_addon_rate_bps, approved_total_installments_cents,
    pricing_version, valid_until
  ) values (
    v_application.store_id, p_application_id, (select auth.uid()), p_action, nullif(trim(p_reason), ''),
    p_approved_sale_amount_cents, p_approved_entry_cents, p_approved_installment_count,
    v_installment_cents, case when p_action = 'approved' then v_application.proposed_payment_frequency end,
    p_approved_addon_rate_bps, v_total_installments_cents, 1, p_valid_until
  );
  update public.applications set status = v_status, updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.' || p_action,
    jsonb_build_object('valid_until', p_valid_until, 'payment_frequency', v_application.proposed_payment_frequency,
      'addon_rate_bps', p_approved_addon_rate_bps, 'pricing_version', 1,
      'total_installments_cents', v_total_installments_cents));
  insert into public.user_notifications (user_id, store_id, application_id, event_type)
  select m.user_id, v_application.store_id, p_application_id, 'application.' || p_action
  from public.user_memberships as m
  where m.store_id = v_application.store_id and m.role in ('store_admin', 'store_staff') and m.active;
end;
$$;

create or replace function public.complete_sale(p_application_id uuid, p_first_due_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_decision public.application_decisions;
  v_sale_id uuid;
  v_regular_installment_cents bigint;
  v_cent_remainder bigint;
begin
  if (select private.current_store_id()) is null then
    raise exception 'store access required' using errcode = '42501';
  end if;
  select * into v_application from public.applications
  where id = p_application_id and store_id = (select private.current_store_id())
  for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'approved' then
    raise exception 'application is not approved' using errcode = '22023';
  end if;

  select * into v_decision from public.application_decisions
  where application_id = p_application_id and action = 'approved'
  order by created_at desc limit 1;
  if not found or v_decision.valid_until < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'approval is missing or expired' using errcode = '22023';
  end if;
  if p_first_due_on > (now() at time zone 'America/Sao_Paulo')::date + 90 then
    raise exception 'first due date too far in the future' using errcode = '22023';
  end if;
  if p_first_due_on < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'first due date cannot be in the past' using errcode = '22023';
  end if;

  v_regular_installment_cents := v_decision.approved_total_installments_cents / v_decision.approved_installment_count;
  v_cent_remainder := mod(v_decision.approved_total_installments_cents, v_decision.approved_installment_count);

  insert into public.sales (store_id, application_id, sale_amount_cents, entry_cents, installment_count,
    installment_cents, payment_frequency, addon_rate_bps, total_installments_cents, pricing_version, created_by)
  values (v_application.store_id, p_application_id, v_decision.approved_sale_amount_cents,
    v_decision.approved_entry_cents, v_decision.approved_installment_count,
    v_decision.approved_installment_cents, v_decision.approved_payment_frequency,
    v_decision.approved_addon_rate_bps, v_decision.approved_total_installments_cents,
    v_decision.pricing_version, (select auth.uid()))
  returning id into v_sale_id;

  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents)
  select v_application.store_id, v_sale_id, n,
    case v_decision.approved_payment_frequency
      -- Postgres keeps the anchor day and clamps to the month end (31/01 + 1 month = 28/02).
      when 'monthly' then (p_first_due_on + make_interval(months => n - 1))::date
      when 'weekly' then p_first_due_on + ((n - 1) * 7)
      else p_first_due_on + ((n - 1) * 15)
    end,
    v_regular_installment_cents + case when n <= v_cent_remainder then 1 else 0 end
  from generate_series(1, v_decision.approved_installment_count) as series(n);

  insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on)
  select i.store_id, i.id, channel, i.due_on
  from public.installments i
  cross join (values ('email'), ('whatsapp')) as channels(channel)
  where i.sale_id = v_sale_id;

  update public.applications set status = 'sale_completed', updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'sale.completed',
    jsonb_build_object('payment_frequency', v_decision.approved_payment_frequency, 'pricing_version', v_decision.pricing_version));
  return v_sale_id;
end;
$$;

-- 2. Pix charges are attached only by the server (service role) after creating them at the bank.
--    Before, a store could call these RPCs directly and store its own Pix code on the entry/fee.
revoke execute on function public.attach_entry_charge(uuid, text, text, timestamptz) from authenticated;
revoke execute on function public.attach_store_fee_charge(uuid, text, text, timestamptz) from authenticated;
grant execute on function public.attach_entry_charge(uuid, text, text, timestamptz) to service_role;
grant execute on function public.attach_store_fee_charge(uuid, text, text, timestamptz) to service_role;

create or replace function public.attach_entry_charge(p_sale_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.entry_status <> 'pending' then raise exception 'entry is not pending' using errcode = '22023'; end if;
  if v_sale.entry_charge_id is not null and v_sale.entry_charge_expires_at > now() then
    raise exception 'an entry charge is still active' using errcode = '22023';
  end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.sales set entry_charge_id = p_charge_id, entry_pix_copy_paste = p_copy_paste, entry_charge_expires_at = p_expires_at where id = v_sale.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'entry.charge_created', jsonb_build_object('sale_id', v_sale.id));
end;
$$;

create or replace function public.attach_store_fee_charge(p_fee_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee public.store_fees;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found then raise exception 'fee not found' using errcode = 'P0002'; end if;
  if v_fee.status <> 'open' then raise exception 'fee is not open' using errcode = '22023'; end if;
  if v_fee.charge_id is not null and v_fee.charge_expires_at > now() then raise exception 'a charge is still active' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.store_fees set charge_id = p_charge_id, pix_copy_paste = p_copy_paste, charge_expires_at = p_expires_at where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, null, 'fee.charge_created', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month));
end;
$$;

-- 3. Billing start is stored once per store, so changing the trial later never re-bills stores.
alter table public.stores add column billing_start_on date;
update public.stores st set billing_start_on = (st.created_at at time zone 'America/Sao_Paulo')::date
  + (select s.trial_days from public.platform_settings s where s.singleton)
where st.billing_start_on is null;

create function private.set_store_billing_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.billing_start_on is null then
    new.billing_start_on := (coalesce(new.created_at, now()) at time zone 'America/Sao_Paulo')::date
      + coalesce((select s.trial_days from public.platform_settings s where s.singleton), 30);
  end if;
  return new;
end;
$$;
create trigger stores_set_billing_start before insert on public.stores
  for each row execute function private.set_store_billing_start();
alter table public.stores alter column billing_start_on set not null;

-- Setup and every missing monthly period up to today (start + k months <= today), so end-of-month
-- anniversaries are billed on their day and a cron outage never skips a month.
create or replace function public.generate_monthly_fees()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_setup integer := 0;
  v_monthly integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_settings from public.platform_settings where singleton;

  if coalesce(v_settings.setup_fee_cents, 0) > 0 then
    insert into public.store_fees (store_id, kind, reference_month, amount_cents, due_on)
    select st.id, 'setup', st.billing_start_on, v_settings.setup_fee_cents, st.billing_start_on
    from public.stores st
    where st.active and st.billing_start_on <= v_today
    on conflict do nothing;
    get diagnostics v_setup = row_count;
  end if;

  if coalesce(v_settings.monthly_fee_cents, 0) > 0 then
    insert into public.store_fees (store_id, kind, reference_month, amount_cents, due_on)
    select st.id, 'monthly', p.period_start, v_settings.monthly_fee_cents, p.period_start
    from public.stores st
    cross join lateral (
      select (st.billing_start_on + make_interval(months => k))::date as period_start
      from generate_series(0, 600) as k
    ) p
    where st.active and st.billing_start_on <= v_today and p.period_start <= v_today
    on conflict do nothing;
    get diagnostics v_monthly = row_count;
  end if;

  return v_setup + v_monthly;
end;
$$;

-- The setup block counts the grace period from when the setup charge was created (never from a
-- date in the past for stores that existed before the setup rule).
create or replace function private.store_is_blocked(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.store_fees f
    cross join public.platform_settings s
    where s.singleton and f.store_id = p_store_id and f.kind = 'setup' and f.status = 'open'
      and greatest(f.due_on, (f.created_at at time zone 'America/Sao_Paulo')::date) + s.setup_block_days
        < (now() at time zone 'America/Sao_Paulo')::date
  );
$$;

-- 4. A blocked store cannot (re)submit drafts or proposals that needed more information.
create function private.assert_store_not_blocked_on_submit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'submitted' and old.status is distinct from 'submitted' and private.store_is_blocked(new.store_id) then
    raise exception 'store blocked: setup fee overdue' using errcode = 'P0001', hint = 'store_blocked';
  end if;
  return new;
end;
$$;
create trigger applications_block_submit before update of status on public.applications
  for each row execute function private.assert_store_not_blocked_on_submit();

-- 5. Payout retries: a payout that failed definitively gets a new idempotency generation, so the
--    bank does not answer with the cached failure; a stuck "processing" keeps the same key.
alter table public.store_payouts add column key_generation integer not null default 0;

create or replace function public.retry_store_payout(p_payout_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.store_payouts;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_payout from public.store_payouts where id = p_payout_id for update;
  if not found or v_payout.status not in ('failed', 'processing') then
    raise exception 'payout cannot be retried' using errcode = '22023';
  end if;
  update public.store_payouts
  set status = 'pending', last_error_code = null,
      key_generation = key_generation + case when v_payout.status = 'failed' then 1 else 0 end
  where id = v_payout.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested', jsonb_build_object('payout_id', v_payout.id, 'previous_status', v_payout.status));
end;
$$;

drop function public.claim_store_payouts(integer);
create function public.claim_store_payouts(p_limit integer default 10)
returns table (
  payout_id uuid, store_id uuid, amount_cents bigint, payout_method text, payout_destination text,
  payout_pix_key_type text, store_name text, protocol text, source text, installment_number integer, key_generation integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.store_payouts p set last_error_code = 'destination_missing'
  from public.stores s
  where s.id = p.store_id and p.status = 'pending' and s.payout_method is null
    and p.last_error_code is distinct from 'destination_missing';

  return query
  with claimed as (
    select p.id from public.store_payouts p
    join public.stores s on s.id = p.store_id
    where p.status = 'pending' and s.payout_method is not null
    order by p.created_at
    limit least(greatest(coalesce(p_limit, 10), 1), 50)
    for update of p skip locked
  ), updated as (
    update public.store_payouts p
    set status = 'processing', attempts = p.attempts + 1, processing_started_at = now(), last_error_code = null
    from claimed c where p.id = c.id
    returning p.*
  )
  select u.id, u.store_id, u.amount_cents, s.payout_method, s.payout_destination, s.payout_pix_key_type,
    s.name, a.protocol, u.source, i.installment_number, u.key_generation
  from updated u
  join public.stores s on s.id = u.store_id
  join public.sales sa on sa.id = u.sale_id
  join public.applications a on a.id = sa.application_id
  left join public.installments i on i.id = u.installment_id;
end;
$$;

-- 6. Payout result that arrives before the worker stored the transfer id is kept and applied later.
create table public.pending_payout_events (
  transfer_id text primary key,
  success boolean not null,
  error_code text check (length(error_code) <= 80),
  received_at timestamptz not null default now()
);
alter table public.pending_payout_events enable row level security;
revoke all on public.pending_payout_events from anon, authenticated;

create or replace function public.record_payout_event(p_provider text, p_event_id text, p_transfer_id text, p_success boolean, p_error_code text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_payout public.store_payouts;
  v_outcome text;
begin
  insert into public.provider_webhook_events (provider, event_id)
  values (p_provider, p_event_id)
  on conflict (provider, event_id) do nothing
  returning id into v_event_id;
  if v_event_id is null then return 'duplicate'; end if;

  select * into v_payout from public.store_payouts where provider_transfer_id = p_transfer_id for update;
  if not found then
    insert into public.pending_payout_events (transfer_id, success, error_code)
    values (p_transfer_id, p_success, left(p_error_code, 80))
    on conflict (transfer_id) do update set success = excluded.success, error_code = excluded.error_code, received_at = now();
    v_outcome := 'pending_transfer_match';
  elsif v_payout.status = 'completed' then
    v_outcome := 'already_completed';
  elsif p_success then
    update public.store_payouts set status = 'completed', completed_at = now(), last_error_code = null where id = v_payout.id;
    v_outcome := 'payout_completed';
  else
    update public.store_payouts set status = 'failed', last_error_code = left(coalesce(p_error_code, 'payout_failed'), 80) where id = v_payout.id;
    v_outcome := 'payout_failed';
  end if;

  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_event_id;
  return v_outcome;
end;
$$;

create or replace function public.finish_store_payout(p_payout_id uuid, p_outcome text, p_transfer_id text default null, p_error_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending public.pending_payout_events;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_outcome not in ('completed', 'processing', 'failed') then
    raise exception 'invalid payout outcome' using errcode = '22023';
  end if;
  update public.store_payouts
  set status = p_outcome,
      provider_transfer_id = coalesce(p_transfer_id, provider_transfer_id),
      last_error_code = left(p_error_code, 80),
      completed_at = case when p_outcome = 'completed' then now() else completed_at end
  where id = p_payout_id and status = 'processing';
  if not found then raise exception 'payout not processing' using errcode = 'P0002'; end if;

  if p_outcome = 'processing' and p_transfer_id is not null then
    delete from public.pending_payout_events where transfer_id = p_transfer_id returning * into v_pending;
    if found then
      update public.store_payouts
      set status = case when v_pending.success then 'completed' else 'failed' end,
          completed_at = case when v_pending.success then now() else null end,
          last_error_code = case when v_pending.success then null else coalesce(v_pending.error_code, 'payout_failed') end
      where id = p_payout_id;
    end if;
  end if;
end;
$$;

-- 7. Operator alerts: "stuck" is measured from the claim, not from the creation.
alter table public.operator_whatsapp_alerts add column claimed_at timestamptz;

create or replace function public.claim_operator_alerts(p_limit integer default 10)
returns table (alert_id uuid, application_id uuid, protocol text, store_name text, customer_first_name text,
  sale_amount_cents bigint, installment_count integer, customer_waiting boolean, resubmitted boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.operator_whatsapp_alerts set status = 'failed', last_error_code = 'delivery_result_unknown'
  where status = 'sending' and claimed_at < now() - interval '15 minutes';
  return query
  with claimed as (
    update public.operator_whatsapp_alerts o
    set status = 'sending', attempts = o.attempts + 1, claimed_at = now()
    where o.id in (
      select x.id from public.operator_whatsapp_alerts x where x.status = 'pending'
      order by x.created_at limit least(greatest(coalesce(p_limit, 10), 1), 50) for update skip locked
    )
    returning o.id, o.application_id, o.store_id
  )
  select c.id, c.application_id, a.protocol, st.name, split_part(cu.full_name, ' ', 1),
    a.proposed_sale_amount_cents, a.proposed_installment_count, a.customer_waiting,
    exists (select 1 from public.application_decisions d where d.application_id = a.id and d.action = 'needs_information')
  from claimed c
  join public.applications a on a.id = c.application_id
  join public.stores st on st.id = c.store_id
  join public.customers cu on cu.id = a.customer_id;
end;
$$;

-- 8. Payments that need operator review are audited (overpayment, cancelled items, unknown charges).
create or replace function public.flag_payment_review(p_charge_id text, p_outcome text, p_amount_cents bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store uuid;
  v_application uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select i.store_id, s.application_id into v_store, v_application
  from public.installments i join public.sales s on s.id = i.sale_id where i.provider_charge_id = p_charge_id;
  if v_store is null then
    select s.store_id, s.application_id into v_store, v_application from public.sales s where s.entry_charge_id = p_charge_id;
  end if;
  if v_store is null then
    select f.store_id into v_store from public.store_fees f where f.charge_id = p_charge_id;
  end if;
  if v_store is null then return; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_application, null, 'payment.needs_review',
    jsonb_build_object('charge_id', p_charge_id, 'outcome', left(p_outcome, 60), 'received_cents', p_amount_cents));
end;
$$;

-- 9. Storage: a store may only delete files not yet registered as application documents.
drop policy application_documents_storage_delete on storage.objects;
create policy application_documents_storage_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'application-documents'
    and split_part(name, '/', 1) = (select private.current_store_id())::text
    and exists (
      select 1 from public.applications a
      where a.id::text = split_part(name, '/', 2)
        and a.store_id = (select private.current_store_id())
        and a.status in ('draft', 'needs_information')
    )
    and not exists (select 1 from public.application_documents d where d.object_path = name)
  );

revoke all on function private.set_store_billing_start() from public;
revoke all on function private.assert_store_not_blocked_on_submit() from public;
revoke all on function public.claim_store_payouts(integer) from public, anon, authenticated;
revoke all on function public.flag_payment_review(text, text, bigint) from public, anon, authenticated;
grant execute on function public.claim_store_payouts(integer) to service_role;
grant execute on function public.flag_payment_review(text, text, bigint) to service_role;
