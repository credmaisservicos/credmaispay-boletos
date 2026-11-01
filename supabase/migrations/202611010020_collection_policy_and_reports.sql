-- Collection policy and financial reports.
-- 1. Late charges: fine (multa) once after the due date + simple monthly interest (juros de mora)
--    prorated per day, both on the installment amount. Limits follow the consumer rules commonly
--    applied (fine up to 2%, interest up to 1% a month). Late charges belong to CredMaisPay: the
--    store payout of an installment never changes.
-- 2. Configurable reminder schedule: optional reminder N days before, the due date, and up to five
--    reminders after the due date.
-- 3. Operator reports: monthly results and receivables aging.

alter table public.platform_settings
  add column late_fee_bps integer not null default 200 check (late_fee_bps between 0 and 200),
  add column late_interest_monthly_bps integer not null default 100 check (late_interest_monthly_bps between 0 and 100),
  add column reminder_days_before integer not null default 0 check (reminder_days_before between 0 and 10),
  add column overdue_reminder_days integer[] not null default '{3,7}'
    check (cardinality(overdue_reminder_days) <= 5 and 1 <= all(overdue_reminder_days) and 60 >= all(overdue_reminder_days));
grant select (late_fee_bps, late_interest_monthly_bps, reminder_days_before, overdue_reminder_days) on public.platform_settings to authenticated;

alter table public.installments
  add column paid_amount_cents bigint check (paid_amount_cents is null or paid_amount_cents > 0),
  add column late_charges_cents bigint not null default 0 check (late_charges_cents >= 0);

-- Same formula as src/lib/billing/late-charges.ts (keep both in sync).
create function private.late_charges_cents(p_amount_cents bigint, p_due_on date, p_on date)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_on <= p_due_on then 0::bigint else
    (round(p_amount_cents::numeric * s.late_fee_bps / 10000)
      + round(p_amount_cents::numeric * s.late_interest_monthly_bps / 10000 * (p_on - p_due_on) / 30))::bigint
  end
  from public.platform_settings s where s.singleton
$$;
revoke all on function private.late_charges_cents(bigint, date, date) from public;

create function public.set_collection_policy(p_late_fee_bps integer, p_late_interest_monthly_bps integer, p_reminder_days_before integer, p_overdue_reminder_days integer[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.platform_settings
  set late_fee_bps = p_late_fee_bps,
      late_interest_monthly_bps = p_late_interest_monthly_bps,
      reminder_days_before = p_reminder_days_before,
      overdue_reminder_days = (select coalesce(array_agg(distinct d order by d), '{}') from unnest(coalesce(p_overdue_reminder_days, '{}')) d),
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;
revoke all on function public.set_collection_policy(integer, integer, integer, integer[]) from public, anon;
grant execute on function public.set_collection_policy(integer, integer, integer, integer[]) to authenticated;

-- Reminder kinds: due, before_N, overdue_N.
alter table public.notification_jobs drop constraint if exists notification_jobs_reminder_kind_check;
alter table public.notification_jobs add constraint notification_jobs_reminder_kind_check
  check (reminder_kind ~ '^(due|before_[0-9]{1,2}|overdue_[0-9]{1,2})$');

create or replace function public.schedule_overdue_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_count integer;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select * into v_settings from public.platform_settings where singleton;
  -- Only dates from today back to 2 days ago: changing the schedule never floods old debts.
  insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on, reminder_kind)
  select i.store_id, i.id, channel.value, step.on_date, step.kind
  from public.installments as i
  cross join (values ('email'), ('whatsapp')) as channel(value)
  cross join lateral (
    select i.due_on - v_settings.reminder_days_before as on_date, 'before_' || v_settings.reminder_days_before as kind
    where v_settings.reminder_days_before > 0
    union all
    select i.due_on + d, 'overdue_' || d from unnest(v_settings.overdue_reminder_days) as d
  ) as step
  where i.status in ('issued', 'sent', 'overdue', 'scheduled')
    and i.boleto_url is not null
    and step.on_date between v_today - 2 and v_today
  on conflict (installment_id, channel, reminder_kind) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Manual write-off with the amount actually received (defaults to installment + late charges on the
-- payment date). The store payout is computed on the installment amount, never on late charges.
drop function public.mark_installment_paid(uuid, date, text);
create function public.mark_installment_paid(p_installment_id uuid, p_paid_on date, p_note text default null, p_received_cents bigint default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_installment public.installments;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_received bigint;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status in ('paid', 'cancelled') then
    raise exception 'installment already paid or cancelled' using errcode = '22023';
  end if;
  v_received := coalesce(p_received_cents, v_installment.amount_cents + private.late_charges_cents(v_installment.amount_cents, v_installment.due_on, p_paid_on));
  if v_received < v_installment.amount_cents or v_received > v_installment.amount_cents * 3 then
    raise exception 'received amount out of range' using errcode = '22023';
  end if;
  perform private.settle_installment(
    v_installment.id, (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', 'installment.paid_manual', (select auth.uid()),
    jsonb_build_object('method', 'manual', 'paid_on', p_paid_on, 'note', nullif(trim(p_note), ''), 'received_cents', v_received)
  );
  update public.installments
  set paid_amount_cents = v_received, late_charges_cents = v_received - v_installment.amount_cents
  where id = v_installment.id;
end;
$$;
revoke all on function public.mark_installment_paid(uuid, date, text, bigint) from public, anon;
grant execute on function public.mark_installment_paid(uuid, date, text, bigint) to authenticated;

-- Monthly results (Brazil months) for the operator.
create function public.financial_report(p_from date, p_to date)
returns table (
  month date, installments_received_cents bigint, late_charges_cents bigint, entries_received_cents bigint,
  payouts_generated_cents bigint, commission_cents bigint, fees_received_cents bigint, credmais_revenue_cents bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  return query
  with months as (
    select generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month')::date as month
  ), inst as (
    select date_trunc('month', i.paid_at at time zone 'America/Sao_Paulo')::date as month,
      sum(coalesce(i.paid_amount_cents, i.amount_cents)) as received, sum(i.late_charges_cents) as late
    from public.installments i
    where i.status = 'paid' and i.paid_at is not null
      and (i.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  ), entries as (
    select date_trunc('month', s.entry_paid_at at time zone 'America/Sao_Paulo')::date as month, sum(s.entry_cents) as received
    from public.sales s
    where s.entry_status = 'paid' and s.entry_paid_at is not null
      and (s.entry_paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  ), payouts as (
    select date_trunc('month', p.created_at at time zone 'America/Sao_Paulo')::date as month,
      sum(p.amount_cents) as amount, sum(p.commission_cents) as commission
    from public.store_payouts p
    where (p.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  ), fees as (
    select date_trunc('month', f.paid_at at time zone 'America/Sao_Paulo')::date as month, sum(f.amount_cents) as received
    from public.store_fees f
    where f.status = 'paid' and f.paid_at is not null
      and (f.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  )
  select m.month,
    coalesce(inst.received, 0)::bigint, coalesce(inst.late, 0)::bigint, coalesce(entries.received, 0)::bigint,
    coalesce(payouts.amount, 0)::bigint, coalesce(payouts.commission, 0)::bigint, coalesce(fees.received, 0)::bigint,
    (coalesce(inst.received, 0) + coalesce(entries.received, 0) - coalesce(payouts.amount, 0) + coalesce(fees.received, 0))::bigint
  from months m
  left join inst on inst.month = m.month
  left join entries on entries.month = m.month
  left join payouts on payouts.month = m.month
  left join fees on fees.month = m.month
  order by m.month;
end;
$$;

-- Open installments of active sales by days past due, per store.
create function public.receivables_aging()
returns table (store_id uuid, store_name text, current_cents bigint, d1_30_cents bigint, d31_60_cents bigint, d61_90_cents bigint, d90_plus_cents bigint, overdue_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select st.id, st.name,
    coalesce(sum(i.amount_cents) filter (where i.due_on >= v_today), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 1 and 30), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 31 and 60), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 61 and 90), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on > 90), 0)::bigint,
    count(i.id) filter (where i.due_on < v_today)
  from public.stores st
  left join public.installments i on i.store_id = st.id and i.status not in ('paid', 'cancelled')
    and exists (select 1 from public.sales s where s.id = i.sale_id and s.status = 'active')
  group by st.id, st.name
  order by st.name;
end;
$$;

revoke all on function public.financial_report(date, date) from public, anon;
grant execute on function public.financial_report(date, date) to authenticated;
revoke all on function public.receivables_aging() from public, anon;
grant execute on function public.receivables_aging() to authenticated;

-- Bank payments record the amount received and the late charges.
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
      -- Amount above the installment = late charges kept by CredMaisPay (the payout is unchanged).
      update public.installments set paid_amount_cents = p_amount_cents, late_charges_cents = greatest(p_amount_cents - v_installment.amount_cents, 0) where id = v_installment.id;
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
