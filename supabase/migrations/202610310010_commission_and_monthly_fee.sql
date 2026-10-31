-- CredMaisPay commission and store monthly fee (user decisions, 2026-10-31):
--   * the crediário owner earns a commission on the product value (default 5%: R$ 1.000 -> R$ 50),
--     deducted from the store payouts, proportionally in every payout (entry and installments);
--   * every store pays a monthly fee (default R$ 99,90) for using the system, charged separately
--     (Pix from CredMaisPay Bank or a boleto registered by the operator).
-- Assumptions to confirm: first fee is for the month after the store was created; no automatic
-- blocking when a fee is late. Nothing here is applied remotely by itself.

-- 1. Settings ----------------------------------------------------------------------------------
alter table public.platform_settings
  add column commission_rate_bps integer not null default 500 check (commission_rate_bps between 0 and 10000),
  add column monthly_fee_cents bigint not null default 9990 check (monthly_fee_cents >= 0 and monthly_fee_cents <= 10000000),
  add column monthly_fee_due_day smallint not null default 10 check (monthly_fee_due_day between 1 and 28);

create function public.set_platform_fees(p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_monthly_fee_due_day integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_commission_rate_bps is null or p_commission_rate_bps not between 0 and 10000
    or p_monthly_fee_cents is null or p_monthly_fee_cents < 0 or p_monthly_fee_cents > 10000000
    or p_monthly_fee_due_day is null or p_monthly_fee_due_day not between 1 and 28 then
    raise exception 'invalid fee settings' using errcode = '22023';
  end if;
  update public.platform_settings
  set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
      monthly_fee_due_day = p_monthly_fee_due_day, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;

-- 2. Commission snapshot on the sale ---------------------------------------------------------
alter table public.sales
  add column commission_rate_bps integer not null default 0 check (commission_rate_bps between 0 and 10000),
  add column commission_cents bigint not null default 0 check (commission_cents >= 0);
alter table public.sales add constraint sales_commission_within_sale check (commission_cents <= sale_amount_cents);

create function private.set_sale_commission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select s.commission_rate_bps into new.commission_rate_bps from public.platform_settings s where s.singleton;
  new.commission_rate_bps := coalesce(new.commission_rate_bps, 0);
  new.commission_cents := round(new.sale_amount_cents::numeric * new.commission_rate_bps / 10000)::bigint;
  return new;
end;
$$;

create trigger sales_set_commission
  before insert on public.sales
  for each row execute function private.set_sale_commission();

-- 3. Net payouts ---------------------------------------------------------------------------------
alter table public.store_payouts
  add column gross_cents bigint,
  add column commission_cents bigint not null default 0 check (commission_cents >= 0);
update public.store_payouts set gross_cents = amount_cents where gross_cents is null;
alter table public.store_payouts alter column gross_cents set not null;

-- Cumulative principal range of one installment: [before, upto) within the sale principal.
create function private.installment_principal_range(p_installment_id uuid)
returns table (before_cents bigint, upto_cents bigint)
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
      coalesce(sum(i.amount_cents) filter (where i.installment_number < t.installment_number), 0) as before
    from target t
    join public.sales s on s.id = t.sale_id
    join public.installments i on i.sale_id = t.sale_id
    group by s.sale_amount_cents, s.entry_cents
  )
  select floor(principal::numeric * before / total)::bigint, floor(principal::numeric * upto / total)::bigint from totals;
$$;

-- Net store share of the gross range [p_from, p_to) of a sale whose gross is the sale amount
-- (entry first, then installment principals). Cumulative rounding makes every payout of the sale
-- add up exactly to sale - commission.
create function private.net_payout_cents(p_sale_id uuid, p_from bigint, p_to bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select (floor((s.sale_amount_cents - s.commission_cents)::numeric * p_to / s.sale_amount_cents)
        - floor((s.sale_amount_cents - s.commission_cents)::numeric * p_from / s.sale_amount_cents))::bigint
  from public.sales s where s.id = p_sale_id;
$$;

create or replace function private.settle_installment(p_installment_id uuid, p_paid_at timestamptz, p_event_type text, p_actor uuid, p_details jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_installment public.installments;
  v_sale public.sales;
  v_before bigint;
  v_upto bigint;
  v_share bigint;
begin
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  select * into v_sale from public.sales where id = v_installment.sale_id;
  update public.installments set status = 'paid', paid_at = coalesce(p_paid_at, now()) where id = v_installment.id;
  update public.notification_jobs set status = 'cancelled', updated_at = now()
  where installment_id = v_installment.id and status = 'scheduled';
  select r.before_cents, r.upto_cents into v_before, v_upto from private.installment_principal_range(v_installment.id) r;
  v_share := private.net_payout_cents(v_sale.id, v_sale.entry_cents + v_before, v_sale.entry_cents + v_upto);
  if v_share > 0 then
    insert into public.store_payouts (store_id, sale_id, installment_id, source, amount_cents, gross_cents, commission_cents)
    values (v_installment.store_id, v_sale.id, v_installment.id, 'installment', v_share, v_upto - v_before, greatest(v_upto - v_before - v_share, 0))
    on conflict do nothing;
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_sale.application_id, p_actor, p_event_type,
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number,
      'payout_cents', v_share, 'commission_cents', greatest(v_upto - v_before - v_share, 0)) || coalesce(p_details, '{}'::jsonb));
  return v_share;
end;
$$;

create or replace function private.settle_entry(p_sale_id uuid, p_paid_at timestamptz, p_event_type text, p_actor uuid, p_details jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_share bigint;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  update public.sales set entry_status = 'paid', entry_paid_at = coalesce(p_paid_at, now()) where id = v_sale.id;
  v_share := private.net_payout_cents(v_sale.id, 0, v_sale.entry_cents);
  if v_share > 0 then
    insert into public.store_payouts (store_id, sale_id, source, amount_cents, gross_cents, commission_cents)
    values (v_sale.store_id, v_sale.id, 'entry', v_share, v_sale.entry_cents, greatest(v_sale.entry_cents - v_share, 0))
    on conflict do nothing;
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, p_actor, p_event_type,
    jsonb_build_object('sale_id', v_sale.id, 'payout_cents', v_share, 'commission_cents', greatest(v_sale.entry_cents - v_share, 0)) || coalesce(p_details, '{}'::jsonb));
end;
$$;

-- 4. Store monthly fee ---------------------------------------------------------------------------
create table public.store_fees (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  reference_month date not null check (extract(day from reference_month) = 1),
  amount_cents bigint not null check (amount_cents > 0),
  due_on date not null,
  status text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  charge_id text unique,
  pix_copy_paste text check (length(pix_copy_paste) <= 1000),
  charge_expires_at timestamptz,
  boleto_url text check (boleto_url ~ '^https://[^[:space:]]+$' and length(boleto_url) <= 2048),
  digitable_line text check (length(digitable_line) <= 120),
  paid_at timestamptz,
  paid_method text check (paid_method in ('bank', 'manual')),
  note text check (length(note) <= 300),
  created_at timestamptz not null default now(),
  constraint store_fees_one_per_month unique (store_id, reference_month)
);
create index store_fees_status_due_idx on public.store_fees (status, due_on);
create index store_fees_store_month_idx on public.store_fees (store_id, reference_month desc);

alter table public.store_fees enable row level security;
revoke all on public.store_fees from anon, authenticated;
grant select on public.store_fees to authenticated;
create policy store_fees_read on public.store_fees for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Called by the notification cron. Creates the current month's fee for every active store created
-- before this month (first fee is the month after the store was created). Idempotent.
create function public.generate_monthly_fees()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_month date := date_trunc('month', v_today)::date;
  v_settings public.platform_settings;
  v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_settings from public.platform_settings where singleton;
  if v_settings.monthly_fee_cents is null or v_settings.monthly_fee_cents <= 0 then return 0; end if;
  insert into public.store_fees (store_id, reference_month, amount_cents, due_on)
  select st.id, v_month, v_settings.monthly_fee_cents, v_month + (v_settings.monthly_fee_due_day - 1)
  from public.stores st
  where st.active and (st.created_at at time zone 'America/Sao_Paulo')::date < v_month
  on conflict (store_id, reference_month) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.attach_store_fee_charge(p_fee_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee public.store_fees;
begin
  select * into v_fee from public.store_fees
  where id = p_fee_id and ((select private.is_operator()) or store_id = (select private.current_store_id()))
  for update;
  if not found then raise exception 'fee not found' using errcode = 'P0002'; end if;
  if v_fee.status <> 'open' then raise exception 'fee is not open' using errcode = '22023'; end if;
  if v_fee.charge_id is not null and v_fee.charge_expires_at > now() then raise exception 'a charge is still active' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000 then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.store_fees set charge_id = p_charge_id, pix_copy_paste = p_copy_paste, charge_expires_at = p_expires_at where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.charge_created', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month));
end;
$$;

create function public.register_store_fee_boleto(p_fee_id uuid, p_boleto_url text, p_digitable_line text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee public.store_fees;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048 or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto details' using errcode = '22023';
  end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  update public.store_fees set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.boleto_registered', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month));
end;
$$;

create function public.mark_store_fee_paid(p_fee_id uuid, p_paid_on date, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee public.store_fees;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  update public.store_fees
  set status = 'paid', paid_at = (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', paid_method = 'manual', note = nullif(trim(p_note), '')
  where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.paid_manual', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'paid_on', p_paid_on, 'note', nullif(trim(p_note), '')));
end;
$$;

create function public.cancel_store_fee(p_fee_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee public.store_fees;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  update public.store_fees set status = 'cancelled', note = trim(p_reason) where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.cancelled', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'reason', trim(p_reason)));
end;
$$;

-- 5. Bank payment confirmation also settles store fees ------------------------------------------
create or replace function public.record_provider_payment(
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
  v_fee public.store_fees;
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
    if found then
      if v_sale.entry_status = 'paid' then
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
    else
      select * into v_fee from public.store_fees where charge_id = p_charge_id for update;
      if not found then
        v_outcome := 'unknown_charge';
      elsif v_fee.status = 'paid' then
        v_outcome := 'already_paid';
      elsif v_fee.status <> 'open' then
        v_outcome := 'fee_not_open';
      elsif p_amount_cents < v_fee.amount_cents then
        v_outcome := 'amount_below_fee';
        insert into public.audit_events (store_id, actor_id, event_type, details)
        values (v_fee.store_id, null, 'payment.amount_mismatch',
          jsonb_build_object('fee_id', v_fee.id, 'expected_cents', v_fee.amount_cents, 'received_cents', p_amount_cents));
      else
        update public.store_fees set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_method = 'bank' where id = v_fee.id;
        insert into public.audit_events (store_id, actor_id, event_type, details)
        values (v_fee.store_id, null, 'fee.paid', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'method', 'bank'));
        v_outcome := 'fee_paid';
      end if;
    end if;
  end if;

  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_event_id;
  return v_outcome;
end;
$$;

-- 6. Dashboard: CredMaisPay share now includes the commission retained on entries --------------
create or replace function public.operator_dashboard(p_since date)
returns table (
  store_id uuid, store_name text, store_active boolean,
  applications bigint, approved bigint, rejected bigint, cancelled bigint, avg_review_minutes numeric,
  sales bigint, sold_cents bigint, received_cents bigint, credmais_share_cents bigint,
  open_cents bigint, overdue_cents bigint, payout_pending_cents bigint, payout_completed_cents bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_since timestamptz := (coalesce(p_since, v_today - 30)::timestamp) at time zone 'America/Sao_Paulo';
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with apps as (
    select a.store_id,
      count(*) as applications,
      count(*) filter (where a.status in ('approved', 'sale_completed')) as approved,
      count(*) filter (where a.status = 'rejected') as rejected,
      count(*) filter (where a.status = 'cancelled') as cancelled,
      avg(extract(epoch from (d.first_decision - a.submitted_at)) / 60) filter (where d.first_decision is not null and a.submitted_at is not null) as avg_review_minutes
    from public.applications a
    left join lateral (
      select min(x.created_at) as first_decision from public.application_decisions x where x.application_id = a.id
    ) d on true
    where coalesce(a.submitted_at, a.created_at) >= v_since and a.status <> 'draft'
    group by a.store_id
  ), sold as (
    select s.store_id, count(*) as sales, sum(s.sale_amount_cents) as sold_cents
    from public.sales s where s.created_at >= v_since group by s.store_id
  ), received as (
    select i.store_id, sum(i.amount_cents) as installment_cents, sum(i.amount_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.installments i
    left join public.store_payouts p on p.installment_id = i.id
    where i.status = 'paid' and i.paid_at >= v_since
    group by i.store_id
  ), entries as (
    select s.store_id, sum(s.entry_cents) as entry_cents, sum(s.entry_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.sales s
    left join public.store_payouts p on p.sale_id = s.id and p.source = 'entry'
    where s.entry_status = 'paid' and s.entry_paid_at >= v_since
    group by s.store_id
  ), balances as (
    select i.store_id,
      sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')) as open_cents,
      sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled') and i.due_on < v_today) as overdue_cents
    from public.installments i group by i.store_id
  ), payouts as (
    select p.store_id,
      sum(p.amount_cents) filter (where p.status in ('pending', 'processing', 'failed')) as pending_cents,
      sum(p.amount_cents) filter (where p.status = 'completed' and p.completed_at >= v_since) as completed_cents
    from public.store_payouts p group by p.store_id
  )
  select st.id, st.name, st.active,
    coalesce(apps.applications, 0), coalesce(apps.approved, 0), coalesce(apps.rejected, 0), coalesce(apps.cancelled, 0),
    round(apps.avg_review_minutes, 1),
    coalesce(sold.sales, 0), coalesce(sold.sold_cents, 0)::bigint,
    (coalesce(received.installment_cents, 0) + coalesce(entries.entry_cents, 0))::bigint,
    (coalesce(received.share_cents, 0) + coalesce(entries.share_cents, 0))::bigint,
    coalesce(balances.open_cents, 0)::bigint, coalesce(balances.overdue_cents, 0)::bigint,
    coalesce(payouts.pending_cents, 0)::bigint, coalesce(payouts.completed_cents, 0)::bigint
  from public.stores st
  left join apps on apps.store_id = st.id
  left join sold on sold.store_id = st.id
  left join received on received.store_id = st.id
  left join entries on entries.store_id = st.id
  left join balances on balances.store_id = st.id
  left join payouts on payouts.store_id = st.id
  order by st.name;
end;
$$;

revoke all on function private.set_sale_commission() from public;
revoke all on function private.installment_principal_range(uuid) from public;
revoke all on function private.net_payout_cents(uuid, bigint, bigint) from public;
revoke all on function public.set_platform_fees(integer, bigint, integer) from public, anon;
revoke all on function public.generate_monthly_fees() from public, anon, authenticated;
revoke all on function public.attach_store_fee_charge(uuid, text, text, timestamptz) from public, anon;
revoke all on function public.register_store_fee_boleto(uuid, text, text) from public, anon;
revoke all on function public.mark_store_fee_paid(uuid, date, text) from public, anon;
revoke all on function public.cancel_store_fee(uuid, text) from public, anon;
revoke all on function public.record_provider_payment(text, text, text, bigint, timestamptz) from public, anon, authenticated;
revoke all on function public.operator_dashboard(date) from public, anon;

grant execute on function public.set_platform_fees(integer, bigint, integer) to authenticated;
grant execute on function public.generate_monthly_fees() to service_role;
grant execute on function public.attach_store_fee_charge(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.register_store_fee_boleto(uuid, text, text) to authenticated;
grant execute on function public.mark_store_fee_paid(uuid, date, text) to authenticated;
grant execute on function public.cancel_store_fee(uuid, text) to authenticated;
grant execute on function public.record_provider_payment(text, text, text, bigint, timestamptz) to service_role;
grant execute on function public.operator_dashboard(date) to authenticated;
