-- CredMaisPay Bank integration: entry Pix charge, provider payment confirmation and
-- payouts (repasses) to the store. Business rules (user decision, 2026-10-31):
--   * boletos and the entry are charged in CredMaisPay's name;
--   * the store is paid per installment actually paid by the customer;
--   * CredMaisPay keeps the surcharge; the store receives the sale principal (sale - entry)
--     split across installments, plus the full entry once it is paid.
-- Provider writes run only through security-definer functions granted to service_role
-- (signed webhook and authenticated cron worker). Nothing here is applied remotely.

-- 1. Entry charge on the sale -------------------------------------------------------------
alter table public.sales
  add column entry_status text not null default 'not_required'
    check (entry_status in ('not_required', 'pending', 'paid')),
  add column entry_charge_id text unique,
  add column entry_pix_copy_paste text check (length(entry_pix_copy_paste) <= 1000),
  add column entry_charge_expires_at timestamptz,
  add column entry_paid_at timestamptz;

-- Sales created before this rule keep 'not_required': their entry was handled outside the system.
create function private.set_sale_entry_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.entry_status := case when new.entry_cents > 0 then 'pending' else 'not_required' end;
  return new;
end;
$$;

create trigger sales_set_entry_status
  before insert on public.sales
  for each row execute function private.set_sale_entry_status();

create unique index installments_provider_charge_unique
  on public.installments (provider_charge_id) where provider_charge_id is not null;

-- 2. Where each store receives its payouts (set by the operator) --------------------------
alter table public.stores
  add column payout_method text check (payout_method in ('transfer', 'pix')),
  add column payout_destination text check (length(payout_destination) between 1 and 140),
  add column payout_pix_key_type text check (payout_pix_key_type in ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'RANDOM')),
  add constraint stores_payout_destination_shape check (
    (payout_method is null and payout_destination is null and payout_pix_key_type is null)
    or (payout_method = 'transfer' and payout_destination is not null and payout_pix_key_type is null)
    or (payout_method = 'pix' and payout_destination is not null and payout_pix_key_type is not null)
  );

-- 3. Payouts --------------------------------------------------------------------------------
create table public.store_payouts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null,
  installment_id uuid references public.installments(id),
  source text not null check (source in ('installment', 'entry')),
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed')),
  attempts integer not null default 0,
  provider_transfer_id text,
  last_error_code text check (length(last_error_code) <= 80),
  created_at timestamptz not null default now(),
  processing_started_at timestamptz,
  completed_at timestamptz,
  constraint store_payouts_sale_same_store foreign key (sale_id, store_id) references public.sales(id, store_id),
  constraint store_payouts_source_shape check ((source = 'installment') = (installment_id is not null))
);

-- One payout per paid installment and one per sale entry: webhook replays cannot pay twice.
create unique index store_payouts_installment_unique on public.store_payouts (installment_id) where installment_id is not null;
create unique index store_payouts_entry_unique on public.store_payouts (sale_id) where source = 'entry';
create unique index store_payouts_transfer_unique on public.store_payouts (provider_transfer_id) where provider_transfer_id is not null;
create index store_payouts_store_created_idx on public.store_payouts (store_id, created_at desc);
create index store_payouts_open_idx on public.store_payouts (status, created_at) where status in ('pending', 'processing');

alter table public.store_payouts enable row level security;
revoke all on public.store_payouts from anon, authenticated;
grant select on public.store_payouts to authenticated;
create policy store_payouts_read on public.store_payouts for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Principal share of one installment, allocated by cumulative amount so that the shares of all
-- installments of a sale add up exactly to (sale - entry), whatever the pricing version.
create function private.installment_principal_cents(p_installment_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  with target as (
    select i.sale_id, i.installment_number from public.installments i where i.id = p_installment_id
  ), totals as (
    select
      s.sale_amount_cents - s.entry_cents as principal,
      sum(i.amount_cents) as total,
      sum(i.amount_cents) filter (where i.installment_number <= t.installment_number) as upto,
      sum(i.amount_cents) filter (where i.installment_number < t.installment_number) as before
    from target t
    join public.sales s on s.id = t.sale_id
    join public.installments i on i.sale_id = t.sale_id
    group by s.sale_amount_cents, s.entry_cents
  )
  select (floor(principal::numeric * upto / total) - floor(principal::numeric * coalesce(before, 0) / total))::bigint
  from totals;
$$;

-- Settles one installment or entry: marks it paid, cancels its pending reminders, creates the
-- store payout and audits. Shared by the bank webhook and the operator's manual write-off.
create function private.settle_installment(p_installment_id uuid, p_paid_at timestamptz, p_event_type text, p_actor uuid, p_details jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_installment public.installments;
  v_application_id uuid;
  v_share bigint;
begin
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  update public.installments set status = 'paid', paid_at = coalesce(p_paid_at, now()) where id = v_installment.id;
  update public.notification_jobs set status = 'cancelled', updated_at = now()
  where installment_id = v_installment.id and status = 'scheduled';
  v_share := private.installment_principal_cents(v_installment.id);
  if v_share > 0 then
    insert into public.store_payouts (store_id, sale_id, installment_id, source, amount_cents)
    values (v_installment.store_id, v_installment.sale_id, v_installment.id, 'installment', v_share)
    on conflict do nothing;
  end if;
  select application_id into v_application_id from public.sales where id = v_installment.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, p_actor, p_event_type,
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number, 'payout_cents', v_share) || coalesce(p_details, '{}'::jsonb));
  return v_share;
end;
$$;

create function private.settle_entry(p_sale_id uuid, p_paid_at timestamptz, p_event_type text, p_actor uuid, p_details jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  update public.sales set entry_status = 'paid', entry_paid_at = coalesce(p_paid_at, now()) where id = v_sale.id;
  insert into public.store_payouts (store_id, sale_id, source, amount_cents)
  values (v_sale.store_id, v_sale.id, 'entry', v_sale.entry_cents)
  on conflict do nothing;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, p_actor, p_event_type,
    jsonb_build_object('sale_id', v_sale.id, 'payout_cents', v_sale.entry_cents) || coalesce(p_details, '{}'::jsonb));
end;
$$;

-- 4. Provider payment confirmation (signed webhook) ----------------------------------------
create function public.record_provider_payment(
  p_provider text,
  p_event_id text,
  p_charge_id text,
  p_amount_cents bigint,
  p_paid_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_installment public.installments;
  v_sale public.sales;
  v_application_id uuid;
  v_outcome text;
begin
  if p_provider is null or p_event_id is null or p_charge_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;

  insert into public.provider_webhook_events (provider, event_id)
  values (p_provider, p_event_id)
  on conflict (provider, event_id) do nothing
  returning id into v_event_id;
  if v_event_id is null then return 'duplicate'; end if;

  select * into v_installment from public.installments where provider_charge_id = p_charge_id for update;
  if found then
    select application_id into v_application_id from public.sales where id = v_installment.sale_id;
    if v_installment.status = 'paid' then
      v_outcome := 'already_paid';
    elsif v_installment.status = 'cancelled' then
      -- Money arrived for a cancelled installment: no payout, operator reviews it.
      v_outcome := 'installment_cancelled';
    elsif p_amount_cents < v_installment.amount_cents then
      v_outcome := 'amount_below_installment';
      insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
      values (v_installment.store_id, v_application_id, null, 'payment.amount_mismatch',
        jsonb_build_object('installment_id', v_installment.id, 'expected_cents', v_installment.amount_cents, 'received_cents', p_amount_cents));
    else
      perform private.settle_installment(v_installment.id, p_paid_at, 'installment.paid', null, jsonb_build_object('method', 'bank'));
      v_outcome := 'installment_paid';
    end if;
  else
    select * into v_sale from public.sales where entry_charge_id = p_charge_id for update;
    if not found then
      v_outcome := 'unknown_charge';
    elsif v_sale.entry_status = 'paid' then
      v_outcome := 'already_paid';
    elsif v_sale.entry_status <> 'pending' then
      v_outcome := 'entry_not_pending';
    elsif p_amount_cents < v_sale.entry_cents then
      v_outcome := 'amount_below_entry';
      insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
      values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
        jsonb_build_object('sale_id', v_sale.id, 'expected_cents', v_sale.entry_cents, 'received_cents', p_amount_cents));
    else
      perform private.settle_entry(v_sale.id, p_paid_at, 'entry.paid', null, jsonb_build_object('method', 'bank'));
      v_outcome := 'entry_paid';
    end if;
  end if;

  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_event_id;
  return v_outcome;
end;
$$;

-- Transfer / Pix payout result reported by the bank.
create function public.record_payout_event(p_provider text, p_event_id text, p_transfer_id text, p_success boolean, p_error_code text default null)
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
    v_outcome := 'unknown_transfer';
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

-- 5. Entry charge attached by the store or operator after creating it at the bank ----------
create function public.attach_entry_charge(p_sale_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
begin
  select * into v_sale from public.sales
  where id = p_sale_id and ((select private.is_operator()) or store_id = (select private.current_store_id()))
  for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.entry_status <> 'pending' then raise exception 'entry is not pending' using errcode = '22023'; end if;
  if v_sale.entry_charge_id is not null and v_sale.entry_charge_expires_at > now() then
    raise exception 'an entry charge is still active' using errcode = '22023';
  end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000 then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.sales
  set entry_charge_id = p_charge_id, entry_pix_copy_paste = p_copy_paste, entry_charge_expires_at = p_expires_at
  where id = v_sale.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'entry.charge_created', jsonb_build_object('sale_id', v_sale.id));
end;
$$;

-- 6. Payout worker (cron) -------------------------------------------------------------------
create function public.claim_store_payouts(p_limit integer default 10)
returns table (
  payout_id uuid, store_id uuid, amount_cents bigint, payout_method text, payout_destination text,
  payout_pix_key_type text, store_name text, protocol text, source text, installment_number integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Stores without a destination stay pending and are flagged for the operator.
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
    s.name, a.protocol, u.source, i.installment_number
  from updated u
  join public.stores s on s.id = u.store_id
  join public.sales sa on sa.id = u.sale_id
  join public.applications a on a.id = sa.application_id
  left join public.installments i on i.id = u.installment_id;
end;
$$;

-- p_outcome: 'completed' (bank confirmed), 'processing' (accepted, result by webhook, or
-- ambiguous: never resent with a new key) or 'failed' (bank rejected it).
create function public.finish_store_payout(p_payout_id uuid, p_outcome text, p_transfer_id text default null, p_error_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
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
end;
$$;

-- Operator puts a failed or stuck payout back in the queue. The worker reuses the same
-- idempotency key (repasse-<payout id>), so the bank returns the first result instead of paying twice.
create function public.retry_store_payout(p_payout_id uuid)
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
  update public.store_payouts set status = 'pending', last_error_code = null where id = v_payout.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested', jsonb_build_object('payout_id', v_payout.id));
end;
$$;

create function public.set_store_payout_destination(p_store_id uuid, p_method text, p_destination text, p_pix_key_type text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_method not in ('transfer', 'pix') or nullif(trim(p_destination), '') is null or length(p_destination) > 140
    or (p_method = 'pix' and p_pix_key_type not in ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'RANDOM')) then
    raise exception 'invalid payout destination' using errcode = '22023';
  end if;
  update public.stores
  set payout_method = p_method, payout_destination = trim(p_destination),
      payout_pix_key_type = case when p_method = 'pix' then p_pix_key_type else null end
  where id = p_store_id;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.payout_destination_updated', jsonb_build_object('method', p_method));
end;
$$;

revoke all on function private.set_sale_entry_status() from public;
revoke all on function private.installment_principal_cents(uuid) from public;
revoke all on function private.settle_installment(uuid, timestamptz, text, uuid, jsonb) from public;
revoke all on function private.settle_entry(uuid, timestamptz, text, uuid, jsonb) from public;
revoke all on function public.record_provider_payment(text, text, text, bigint, timestamptz) from public, anon, authenticated;
revoke all on function public.record_payout_event(text, text, text, boolean, text) from public, anon, authenticated;
revoke all on function public.claim_store_payouts(integer) from public, anon, authenticated;
revoke all on function public.finish_store_payout(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.attach_entry_charge(uuid, text, text, timestamptz) from public, anon;
revoke all on function public.retry_store_payout(uuid) from public, anon;
revoke all on function public.set_store_payout_destination(uuid, text, text, text) from public, anon;

grant execute on function public.record_provider_payment(text, text, text, bigint, timestamptz) to service_role;
grant execute on function public.record_payout_event(text, text, text, boolean, text) to service_role;
grant execute on function public.claim_store_payouts(integer) to service_role;
grant execute on function public.finish_store_payout(uuid, text, text, text) to service_role;
grant execute on function public.attach_entry_charge(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.retry_store_payout(uuid) to authenticated;
grant execute on function public.set_store_payout_destination(uuid, text, text, text) to authenticated;
