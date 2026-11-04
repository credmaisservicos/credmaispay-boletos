-- Operator panel wave: money reconciliation, totals computed in the database and monthly series for charts.
-- Everything is read-only for operators except review_reconciliation_item (finance/admin, audited).

-- 1. Bank payment events keep the charge and the amount received, so exceptions can be reconciled later.
alter table public.provider_webhook_events add column charge_id text check (length(charge_id) <= 120);
alter table public.provider_webhook_events add column amount_cents bigint check (amount_cents is null or amount_cents > 0);
create index provider_webhook_events_outcome_idx on public.provider_webhook_events (outcome, received_at desc);

-- 2. Reconciliation exceptions an operator already checked (by kind + reference). Written only by the function below.
create table public.reconciliation_reviews (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('payment', 'payout_event')),
  ref text not null check (length(ref) between 1 and 120),
  note text not null check (length(note) between 3 and 500),
  reviewed_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint reconciliation_reviews_unique unique (kind, ref)
);
alter table public.reconciliation_reviews enable row level security;
revoke all on public.reconciliation_reviews from anon, authenticated;
grant select on public.reconciliation_reviews to authenticated;
create policy reconciliation_reviews_operator_read on public.reconciliation_reviews for select to authenticated
  using ((select private.is_operator()));

-- 3. Bank webhook: exact body of 202611040075 except that the event row also stores the charge and the amount.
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
  v_topup public.store_credit_topups;
  v_payoff_id uuid;
  v_application_id uuid;
  v_outcome text;
begin
  if p_provider is null or p_event_id is null or p_charge_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;

  insert into public.provider_webhook_events (provider, event_id, charge_id, amount_cents)
  values (p_provider, p_event_id, left(p_charge_id, 120), p_amount_cents)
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
      if found then
        if v_fee.status = 'paid' then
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
      else
        select * into v_topup from public.store_credit_topups where charge_id = p_charge_id for update;
        if not found then
          select id into v_payoff_id from public.sale_payoffs where charge_id = p_charge_id;
          if v_payoff_id is null then
            v_outcome := 'unknown_charge';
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

  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_event_id;
  return v_outcome;
end;
$$;

revoke all on function public.record_provider_payment(text, text, text, bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.record_provider_payment(text, text, text, bigint, timestamptz) to service_role;

-- 4. Open money exceptions, newest first. Kinds:
--   unknown_charge     payment for a charge the system does not know (money received, nothing settled);
--   duplicate_payment  payment for something already paid (money received twice: refund or credit);
--   payment_problem    other payments not settled (amount below, cancelled installment, entry/fee not open, payoff changed);
--   payout_event       bank payout confirmation with no matching payout for more than 1 h;
--   payout_stuck       payout in processing for more than 1 h.
create function private.reconciliation_items()
returns table (kind text, ref text, happened_at timestamptz, charge_id text, amount_cents bigint, outcome text, store_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select case when e.outcome = 'unknown_charge' then 'unknown_charge' when e.outcome = 'already_paid' then 'duplicate_payment' else 'payment_problem' end,
    e.id::text, e.received_at, e.charge_id, e.amount_cents, e.outcome,
    coalesce(
      (select i.store_id from public.installments i where i.provider_charge_id = e.charge_id limit 1),
      (select s.store_id from public.sales s where s.entry_charge_id = e.charge_id limit 1),
      (select f.store_id from public.store_fees f where f.charge_id = e.charge_id limit 1),
      (select t.store_id from public.store_credit_topups t where t.charge_id = e.charge_id limit 1),
      (select p.store_id from public.sale_payoffs p where p.charge_id = e.charge_id limit 1))
  from public.provider_webhook_events e
  where e.outcome in ('unknown_charge', 'already_paid', 'installment_cancelled', 'amount_below_installment', 'entry_not_pending',
      'amount_below_entry', 'fee_not_open', 'amount_below_fee', 'amount_below_topup', 'amount_below_payoff', 'payoff_installments_changed')
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = e.id::text)
  union all
  select 'payout_event', p.transfer_id, p.received_at, null, null, case when p.success then 'payout_completed' else coalesce(p.error_code, 'payout_failed') end, null
  from public.pending_payout_events p
  where p.received_at < now() - interval '1 hour'
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payout_event' and r.ref = p.transfer_id)
  union all
  select 'payout_stuck', p.id::text, p.processing_started_at, null, p.amount_cents, p.last_error_code, p.store_id
  from public.store_payouts p
  where p.status = 'processing' and p.processing_started_at < now() - interval '1 hour'
$$;
revoke all on function private.reconciliation_items() from public, anon, authenticated;

create function public.operator_reconciliation(p_kind text default null, p_limit integer default 200)
returns table (kind text, ref text, happened_at timestamptz, charge_id text, amount_cents bigint, outcome text, store_id uuid, store_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select x.kind, x.ref, x.happened_at, x.charge_id, x.amount_cents, x.outcome, x.store_id, st.name
  from private.reconciliation_items() x
  left join public.stores st on st.id = x.store_id
  where p_kind is null or x.kind = p_kind
  order by x.happened_at desc nulls last
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end;
$$;

create function public.operator_reconciliation_summary()
returns table (kind text, item_count bigint, amount_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select k.kind, count(x.ref)::bigint, coalesce(sum(x.amount_cents), 0)::bigint
  from unnest(array['unknown_charge', 'duplicate_payment', 'payment_problem', 'payout_event', 'payout_stuck']) as k(kind)
  left join private.reconciliation_items() x on x.kind = k.kind
  group by k.kind;
end;
$$;

-- Finance/admin marks a payment or payout-confirmation exception as checked (stuck payouts are re-queried instead).
create function public.review_reconciliation_item(p_kind text, p_ref text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review_kind text;
  v_charge text;
  v_amount bigint;
  v_outcome text;
  v_store uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  if p_note is null or length(trim(p_note)) < 3 or length(p_note) > 500 then raise exception 'note required' using errcode = '22023'; end if;
  select x.charge_id, x.amount_cents, x.outcome, x.store_id into v_charge, v_amount, v_outcome, v_store
  from private.reconciliation_items() x where x.kind = p_kind and x.ref = p_ref and x.kind <> 'payout_stuck';
  if not found then raise exception 'item not found' using errcode = 'P0002'; end if;
  v_review_kind := case when p_kind = 'payout_event' then 'payout_event' else 'payment' end;
  insert into public.reconciliation_reviews (kind, ref, note, reviewed_by) values (v_review_kind, p_ref, trim(p_note), (select auth.uid()));
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'reconciliation.reviewed',
    jsonb_build_object('kind', p_kind, 'ref', p_ref, 'charge_id', v_charge, 'amount_cents', v_amount, 'outcome', v_outcome, 'note', trim(p_note)));
end;
$$;

-- 5. System health: same checks as 202611010018 plus open payment exceptions from the reconciliation.
create or replace function public.system_health()
returns table (check_key text, item_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.is_operator()) or (select auth.role()) = 'service_role') then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  return query
  select 'payouts_failed', count(*) from public.store_payouts where status = 'failed'
  union all
  select 'payouts_stuck', count(*) from public.store_payouts where status = 'processing' and processing_started_at < now() - interval '1 hour'
  union all
  select 'payout_events_unmatched', count(*) from public.pending_payout_events where received_at < now() - interval '1 hour'
  union all
  select 'notifications_failed', count(*) from public.notification_jobs where status = 'failed'
  union all
  select 'notifications_stuck', count(*) from public.notification_jobs where status = 'sending' and updated_at < now() - interval '1 hour'
  union all
  select 'payments_review', count(*) from public.audit_events where event_type in ('payment.needs_review', 'payment.amount_mismatch') and created_at > now() - interval '7 days'
  union all
  select 'payments_unknown_charge', count(*) from private.reconciliation_items() x where x.kind = 'unknown_charge'
  union all
  select 'payments_duplicate', count(*) from private.reconciliation_items() x where x.kind = 'duplicate_payment'
  union all
  select 'stores_blocked', count(*) from public.stores s where s.active and private.store_is_blocked(s.id);
end;
$$;

-- 6. Sales cohorts since a day: what each month sold and how its installments are doing today.
create function public.sales_cohort_report(p_from date)
returns table (month text, sales bigint, sold_cents bigint, cancelled bigint, financed_cents bigint, paid_cents bigint, late_cents bigint, late30_cents bigint)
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
  with s as (
    select x.id, to_char(x.created_at at time zone 'America/Sao_Paulo', 'YYYY-MM') as month, x.sale_amount_cents, x.status
    from public.sales x where x.created_at >= (p_from::timestamp at time zone 'America/Sao_Paulo')
  ), i as (
    select s.month, sum(x.amount_cents) as financed,
      coalesce(sum(x.amount_cents) filter (where x.status = 'paid'), 0) as paid,
      coalesce(sum(x.amount_cents) filter (where x.status <> 'paid' and x.due_on < v_today), 0) as late,
      coalesce(sum(x.amount_cents) filter (where x.status <> 'paid' and v_today - x.due_on > 30), 0) as late30
    from s join public.installments x on x.sale_id = s.id
    where x.status <> 'cancelled'
    group by s.month
  ), m as (
    select s.month, count(*) as sales, sum(s.sale_amount_cents) as sold, count(*) filter (where s.status = 'cancelled') as cancelled
    from s group by s.month
  )
  select m.month, m.sales::bigint, m.sold::bigint, m.cancelled::bigint,
    coalesce(i.financed, 0)::bigint, coalesce(i.paid, 0)::bigint, coalesce(i.late, 0)::bigint, coalesce(i.late30, 0)::bigint
  from m left join i on i.month = m.month
  order by m.month desc;
end;
$$;

-- 7. Open overdue installments (not written off) per days-late bucket [p_mins[i], p_maxs[i]].
create function public.overdue_buckets(p_mins integer[], p_maxs integer[])
returns table (bucket integer, item_count bigint, amount_cents bigint)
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
  if coalesce(array_length(p_mins, 1), 0) <> coalesce(array_length(p_maxs, 1), 0) or coalesce(array_length(p_mins, 1), 0) > 20 then
    raise exception 'invalid buckets' using errcode = '22023';
  end if;
  return query
  select b.ord::integer, count(x.id)::bigint, coalesce(sum(x.amount_cents), 0)::bigint
  from unnest(p_mins, p_maxs) with ordinality as b(min_days, max_days, ord)
  left join public.installments x on x.due_on < v_today and x.status not in ('paid', 'cancelled') and x.written_off_at is null
    and v_today - x.due_on between b.min_days and b.max_days
  group by b.ord order by b.ord;
end;
$$;

-- 8. Analysis time per operator: first decision of each request decided since p_since, minus its submission.
create function public.operator_review_times(p_since date)
returns table (operator_id uuid, decisions bigint, avg_minutes numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with first_decision as (
    select distinct on (d.application_id) d.application_id, d.operator_id, d.created_at
    from public.application_decisions d
    where d.created_at >= (p_since::timestamp at time zone 'America/Sao_Paulo')
    order by d.application_id, d.created_at, d.id
  ), timed as (
    select f.operator_id, extract(epoch from (f.created_at - coalesce(a.submitted_at, a.created_at))) / 60 as minutes
    from first_decision f join public.applications a on a.id = f.application_id
  )
  select t.operator_id, count(*)::bigint, round(avg(t.minutes)::numeric, 1)
  from timed t where t.minutes >= 0
  group by t.operator_id
  order by count(*) desc;
end;
$$;

-- 9. Payouts: count and amount per status, and amount completed per month (last p_months months).
create function public.payout_status_summary()
returns table (status text, item_count bigint, amount_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select p.status, count(*)::bigint, coalesce(sum(p.amount_cents), 0)::bigint from public.store_payouts p group by p.status;
end;
$$;

create function public.payout_monthly(p_months integer default 12)
returns table (month date, completed_cents bigint, payouts bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_first date := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - make_interval(months => least(greatest(coalesce(p_months, 12), 1), 36) - 1))::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select g.month::date, coalesce(sum(p.amount_cents), 0)::bigint, count(p.id)::bigint
  from generate_series(v_first::timestamp, (now() at time zone 'America/Sao_Paulo')::date::timestamp, interval '1 month') as g(month)
  left join public.store_payouts p on p.status = 'completed'
    and date_trunc('month', p.completed_at at time zone 'America/Sao_Paulo') = g.month
  group by g.month order by g.month;
end;
$$;

-- 10. Month by month (last p_months months), all stores or one store: requests, decisions, sales and what is overdue
-- today from installments due in that month.
create function public.operator_monthly_series(p_months integer default 12, p_store_id uuid default null)
returns table (month date, applications bigint, approved bigint, rejected bigint, sales bigint, sold_cents bigint, overdue_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_first date := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - make_interval(months => least(greatest(coalesce(p_months, 12), 1), 36) - 1))::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with months as (
    select g.month::date as month from generate_series(v_first::timestamp, v_today::timestamp, interval '1 month') as g(month)
  ), apps as (
    select date_trunc('month', coalesce(a.submitted_at, a.created_at) at time zone 'America/Sao_Paulo')::date as month,
      count(*) as applications,
      count(*) filter (where a.status in ('approved', 'sale_completed')) as approved,
      count(*) filter (where a.status = 'rejected') as rejected
    from public.applications a
    where a.status <> 'draft' and coalesce(a.submitted_at, a.created_at) >= (v_first::timestamp at time zone 'America/Sao_Paulo')
      and (p_store_id is null or a.store_id = p_store_id)
    group by 1
  ), sold as (
    select date_trunc('month', s.created_at at time zone 'America/Sao_Paulo')::date as month, count(*) as sales, sum(s.sale_amount_cents) as sold_cents
    from public.sales s
    where s.status <> 'cancelled' and s.created_at >= (v_first::timestamp at time zone 'America/Sao_Paulo')
      and (p_store_id is null or s.store_id = p_store_id)
    group by 1
  ), late as (
    select date_trunc('month', i.due_on)::date as month, sum(i.amount_cents) as overdue_cents
    from public.installments i
    where i.status not in ('paid', 'cancelled') and i.due_on < v_today and i.due_on >= v_first
      and (p_store_id is null or i.store_id = p_store_id)
    group by 1
  )
  select m.month, coalesce(a.applications, 0)::bigint, coalesce(a.approved, 0)::bigint, coalesce(a.rejected, 0)::bigint,
    coalesce(s.sales, 0)::bigint, coalesce(s.sold_cents, 0)::bigint, coalesce(l.overdue_cents, 0)::bigint
  from months m
  left join apps a on a.month = m.month
  left join sold s on s.month = m.month
  left join late l on l.month = m.month
  order by m.month;
end;
$$;

revoke all on function public.operator_reconciliation(text, integer) from public, anon;
revoke all on function public.operator_reconciliation_summary() from public, anon;
revoke all on function public.review_reconciliation_item(text, text, text) from public, anon;
revoke all on function public.sales_cohort_report(date) from public, anon;
revoke all on function public.overdue_buckets(integer[], integer[]) from public, anon;
revoke all on function public.operator_review_times(date) from public, anon;
revoke all on function public.payout_status_summary() from public, anon;
revoke all on function public.payout_monthly(integer) from public, anon;
revoke all on function public.operator_monthly_series(integer, uuid) from public, anon;
grant execute on function public.operator_reconciliation(text, integer) to authenticated;
grant execute on function public.operator_reconciliation_summary() to authenticated;
grant execute on function public.review_reconciliation_item(text, text, text) to authenticated;
grant execute on function public.sales_cohort_report(date) to authenticated;
grant execute on function public.overdue_buckets(integer[], integer[]) to authenticated;
grant execute on function public.operator_review_times(date) to authenticated;
grant execute on function public.payout_status_summary() to authenticated;
grant execute on function public.payout_monthly(integer) to authenticated;
grant execute on function public.operator_monthly_series(integer, uuid) to authenticated;
