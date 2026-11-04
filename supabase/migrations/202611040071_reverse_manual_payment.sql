-- Undo a manual write-off (baixa manual) of an installment or of a sale entry, by finance/admin.
-- Safety rules:
-- * only payments registered manually (paid_method 'manual'); a bank-confirmed payment never reverses;
-- * only while every payout created by that payment is still waiting and was never handed to the bank
--   (attempts = 0 and no provider transfer id). Otherwise the money may already have left: refused;
-- * the payouts are kept as history with status 'cancelled' and are ignored by every summary;
-- * a later payment (bank or manual) creates a new payout: the "one payout per installment/entry"
--   unique indexes ignore cancelled payouts, and settle_* keep "on conflict do nothing" for the rest.
-- Reminders still in the future come back; pending receipts expire. A receipt already sent cannot be undone.

-- ---------------------------------------------------------------------------------------------
-- 1. Payout status 'cancelled'.
alter table public.store_payouts drop constraint store_payouts_status_check;
alter table public.store_payouts add constraint store_payouts_status_check
  check (status in ('pending', 'processing', 'completed', 'failed', 'cancelled'));
alter table public.store_payouts
  add column cancelled_at timestamptz,
  add column cancelled_by uuid references auth.users(id) on delete set null,
  add column cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 300),
  add constraint store_payouts_cancel_shape check ((status = 'cancelled') = (cancelled_at is not null));

drop index public.store_payouts_installment_unique;
create unique index store_payouts_installment_unique on public.store_payouts (installment_id)
  where installment_id is not null and status <> 'cancelled';
drop index public.store_payouts_entry_unique;
create unique index store_payouts_entry_unique on public.store_payouts (sale_id)
  where source = 'entry' and status <> 'cancelled';

-- ---------------------------------------------------------------------------------------------
-- 2. How the installment / entry was paid. Null for history without an audit trail (never reversible).
alter table public.installments add column paid_method text check (paid_method in ('bank', 'manual'));
alter table public.sales add column entry_paid_method text check (entry_paid_method in ('bank', 'manual'));

update public.installments i
set paid_method = case e.event_type when 'installment.paid_manual' then 'manual' else 'bank' end
from (
  select distinct on (details->>'installment_id') details->>'installment_id' as installment_id, event_type
  from public.audit_events
  where event_type in ('installment.paid', 'installment.paid_manual')
  order by details->>'installment_id', created_at desc
) e
where i.status = 'paid' and i.id::text = e.installment_id;

update public.sales s
set entry_paid_method = case e.event_type when 'entry.paid_manual' then 'manual' else 'bank' end
from (
  select distinct on (details->>'sale_id') details->>'sale_id' as sale_id, event_type
  from public.audit_events
  where event_type in ('entry.paid', 'entry.paid_manual')
  order by details->>'sale_id', created_at desc
) e
where s.entry_status = 'paid' and s.id::text = e.sale_id;

-- settle_installment / settle_entry: same body as 202610310010 plus the paid method (from p_details.method,
-- 'bank' from the webhook, 'manual' from the operator) and the status before payment in the audit event.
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
  update public.installments
  set status = 'paid', paid_at = coalesce(p_paid_at, now()),
      paid_method = case when p_details->>'method' in ('bank', 'manual') then p_details->>'method' end
  where id = v_installment.id;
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
      'payout_cents', v_share, 'commission_cents', greatest(v_upto - v_before - v_share, 0),
      'previous_status', v_installment.status) || coalesce(p_details, '{}'::jsonb));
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
  update public.sales
  set entry_status = 'paid', entry_paid_at = coalesce(p_paid_at, now()),
      entry_paid_method = case when p_details->>'method' in ('bank', 'manual') then p_details->>'method' end
  where id = v_sale.id;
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
revoke all on function private.settle_installment(uuid, timestamptz, text, uuid, jsonb) from public;
revoke all on function private.settle_entry(uuid, timestamptz, text, uuid, jsonb) from public;

-- ---------------------------------------------------------------------------------------------
-- 3. Cancels the open payouts of one payment, or refuses when any of them may have reached the bank.
-- The caller already holds the lock on the installment / sale. Returns the cancelled payouts.
create function private.cancel_unsent_payouts(p_installment_id uuid, p_entry_sale_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_payout public.store_payouts;
  v_cancelled jsonb := '[]'::jsonb;
begin
  for v_payout in
    select * from public.store_payouts p
    where p.status <> 'cancelled'
      and ((p_installment_id is not null and p.installment_id = p_installment_id)
        or (p_entry_sale_id is not null and p.sale_id = p_entry_sale_id and p.source = 'entry'))
    for update
  loop
    -- A payout that was ever claimed by the worker (attempts > 0) or has a transfer id may already be paid.
    if v_payout.status not in ('pending', 'failed') or v_payout.attempts > 0 or v_payout.provider_transfer_id is not null then
      raise exception 'payout already sent to the bank' using errcode = '22023';
    end if;
    update public.store_payouts
    set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), cancel_reason = p_reason
    where id = v_payout.id;
    v_cancelled := v_cancelled || jsonb_build_object('payout_id', v_payout.id, 'amount_cents', v_payout.amount_cents,
      'commission_cents', v_payout.commission_cents, 'status', v_payout.status);
  end loop;
  return v_cancelled;
end $$;
revoke all on function private.cancel_unsent_payouts(uuid, uuid, text) from public;

create function public.reverse_manual_payment(p_installment_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_installment public.installments;
  v_sale public.sales;
  v_reason text := trim(coalesce(p_reason, ''));
  v_status text;
  v_payouts jsonb;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(v_reason) < 3 or length(v_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status <> 'paid' then raise exception 'installment is not paid' using errcode = '22023'; end if;
  if v_installment.paid_method is distinct from 'manual' then
    raise exception 'only a manual payment can be reversed' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = v_installment.sale_id for update;
  if v_sale.status = 'cancelled' then raise exception 'sale is cancelled' using errcode = '22023'; end if;

  v_payouts := private.cancel_unsent_payouts(v_installment.id, null, v_reason);

  -- Status before the payment, kept in the payment audit event since this migration; older rows fall
  -- back to "issued" when a boleto exists, otherwise "scheduled" (overdue is derived from due_on).
  select e.details->>'previous_status' into v_status
  from public.audit_events e
  where e.application_id = v_sale.application_id and e.event_type = 'installment.paid_manual'
    and e.details->>'installment_id' = v_installment.id::text
  order by e.created_at desc limit 1;
  if v_status is null or v_status not in ('scheduled', 'issued', 'sent', 'overdue', 'failed') then
    v_status := case when v_installment.boleto_url is not null or v_installment.provider_charge_id is not null then 'issued' else 'scheduled' end;
  end if;

  update public.installments
  set status = v_status, paid_at = null, paid_amount_cents = null, late_charges_cents = 0, paid_method = null
  where id = v_installment.id;
  -- Reminders cancelled by the payment come back when still in the future; the daily job adds overdue ones.
  update public.notification_jobs set status = 'scheduled', updated_at = now()
  where installment_id = v_installment.id and status = 'cancelled' and scheduled_on >= v_today;
  update public.payment_receipts set status = 'expired' where installment_id = v_installment.id and status = 'pending';

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_sale.application_id, (select auth.uid()), 'installment.payment_reversed',
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number,
      'amount_cents', v_installment.amount_cents, 'paid_at', v_installment.paid_at,
      'paid_amount_cents', v_installment.paid_amount_cents, 'late_charges_cents', v_installment.late_charges_cents,
      'restored_status', v_status, 'payouts', v_payouts, 'reason', v_reason));
end $$;
revoke all on function public.reverse_manual_payment(uuid, text) from public, anon;
grant execute on function public.reverse_manual_payment(uuid, text) to authenticated;

create function public.reverse_manual_entry_payment(p_sale_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_reason text := trim(coalesce(p_reason, ''));
  v_payouts jsonb;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(v_reason) < 3 or length(v_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.entry_status <> 'paid' then raise exception 'entry is not paid' using errcode = '22023'; end if;
  if v_sale.entry_paid_method is distinct from 'manual' then
    raise exception 'only a manual payment can be reversed' using errcode = '22023';
  end if;
  if v_sale.status = 'cancelled' then raise exception 'sale is cancelled' using errcode = '22023'; end if;

  v_payouts := private.cancel_unsent_payouts(null, v_sale.id, v_reason);
  update public.sales set entry_status = 'pending', entry_paid_at = null, entry_paid_method = null where id = v_sale.id;

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'entry.payment_reversed',
    jsonb_build_object('sale_id', v_sale.id, 'entry_cents', v_sale.entry_cents, 'paid_at', v_sale.entry_paid_at,
      'payouts', v_payouts, 'reason', v_reason));
end $$;
revoke all on function public.reverse_manual_entry_payment(uuid, text) from public, anon;
grant execute on function public.reverse_manual_entry_payment(uuid, text) to authenticated;

-- Admins are alerted about the reversals too (same list as 202611040064 plus the two new events).
create or replace function private.alert_sensitive_audit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_type in ('installment.paid_manual', 'installment.cancelled', 'installment.written_off', 'store.fees_changed',
    'installment.write_off_reversed', 'fee.reopened', 'installment.payment_reversed', 'entry.payment_reversed') then
    perform private.notify_operator_admins(new.store_id, new.application_id, new.actor_id, 'sensitive.action', '/operador/seguranca',
      jsonb_build_object('action', new.event_type) || coalesce(new.details, '{}'::jsonb));
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. Summaries ignore cancelled payouts. Bodies copied from their latest versions; only the payout filter changes.
-- payout_summary lists fixed statuses (pending/processing/completed/failed): cancelled is already left out.
-- claim_store_payouts only claims 'pending'; retry_store_payout only 'failed'/'processing': a cancelled payout is never sent.

-- operator_dashboard: 202611020056.
CREATE OR REPLACE FUNCTION public.operator_dashboard(p_since date)
 RETURNS TABLE(store_id uuid, store_name text, store_active boolean, applications bigint, approved bigint, rejected bigint, cancelled bigint, avg_review_minutes numeric, sales bigint, sold_cents bigint, received_cents bigint, credmais_share_cents bigint, open_cents bigint, overdue_cents bigint, payout_pending_cents bigint, payout_completed_cents bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      avg(extract(epoch from (d.first_decision - a.submitted_at)) / 60) filter (where d.first_decision >= a.submitted_at) as avg_review_minutes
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
    left join public.store_payouts p on p.installment_id = i.id and p.status <> 'cancelled'
    where i.status = 'paid' and i.paid_at >= v_since
    group by i.store_id
  ), entries as (
    select s.store_id, sum(s.entry_cents) as entry_cents, sum(s.entry_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.sales s
    left join public.store_payouts p on p.sale_id = s.id and p.source = 'entry' and p.status <> 'cancelled'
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
$function$;

-- financial_report: 202611010022.
create or replace function public.financial_report(p_from date, p_to date)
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
    from (
      select i.paid_at, i.paid_amount_cents, i.amount_cents, i.late_charges_cents from public.installments i where i.status = 'paid'
      union all
      select ai.paid_at, ai.paid_amount_cents, ai.amount_cents, ai.late_charges_cents from public.agreement_installments ai where ai.status = 'paid'
    ) i
    where i.paid_at is not null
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
    where p.status <> 'cancelled' and (p.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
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

-- monthly_closing: 202611010041.
create or replace function public.monthly_closing(p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := (date_trunc('month', p_month)::date)::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz := ((date_trunc('month', p_month) + interval '1 month')::date)::timestamp at time zone 'America/Sao_Paulo';
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if not ((select private.operator_can('finance')) or (select private.operator_can('settings'))) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'month', date_trunc('month', p_month)::date,
    'installments_cents', (select coalesce(sum(coalesce(paid_amount_cents, amount_cents)), 0) from public.installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'installments_count', (select count(*) from public.installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'late_charges_cents', (select coalesce(sum(late_charges_cents), 0) from public.installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'entries_cents', (select coalesce(sum(entry_cents), 0) from public.sales where entry_paid_at >= v_from and entry_paid_at < v_to),
    'agreements_cents', (select coalesce(sum(coalesce(paid_amount_cents, amount_cents)), 0) from public.agreement_installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'payouts_generated_cents', (select coalesce(sum(amount_cents), 0) from public.store_payouts where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'commission_cents', (select coalesce(sum(commission_cents), 0) from public.store_payouts where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'payouts_completed_cents', (select coalesce(sum(amount_cents), 0) from public.store_payouts where completed_at >= v_from and completed_at < v_to and status = 'completed'),
    'fees_cents', (select coalesce(sum(amount_cents), 0) from public.store_fees where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'sales_count', (select count(*) from public.sales where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'sales_cents', (select coalesce(sum(sale_amount_cents), 0) from public.sales where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'financed_cents', (select coalesce(sum(total_installments_cents), 0) from public.sales where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'overdue_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales s on s.id = i.sale_id
      where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on <= v_end and i.due_on < (now() at time zone 'America/Sao_Paulo')::date),
    'open_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales s on s.id = i.sale_id
      where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null)
  );
end; $$;

-- monthly_closing_by_store: 202611010046.
create or replace function public.monthly_closing_by_store(p_month date)
returns table (store_id uuid, name text, received_cents bigint, payouts_cents bigint, commission_cents bigint, fees_cents bigint, result_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_from timestamptz := (date_trunc('month', p_month)::date)::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz := ((date_trunc('month', p_month) + interval '1 month')::date)::timestamp at time zone 'America/Sao_Paulo';
begin
  if not ((select private.operator_can('finance')) or (select private.operator_can('settings'))) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with r as (
    select s.id as store_id, s.name,
      (select coalesce(sum(coalesce(i.paid_amount_cents, i.amount_cents)), 0) from public.installments i where i.store_id = s.id and i.status = 'paid' and i.paid_at >= v_from and i.paid_at < v_to)
      + (select coalesce(sum(x.entry_cents), 0) from public.sales x where x.store_id = s.id and x.entry_paid_at >= v_from and x.entry_paid_at < v_to)
      + (select coalesce(sum(coalesce(ai.paid_amount_cents, ai.amount_cents)), 0) from public.agreement_installments ai where ai.store_id = s.id and ai.status = 'paid' and ai.paid_at >= v_from and ai.paid_at < v_to) as received,
      (select coalesce(sum(p.amount_cents), 0) from public.store_payouts p where p.store_id = s.id and p.status <> 'cancelled' and p.created_at >= v_from and p.created_at < v_to) as payouts,
      (select coalesce(sum(p.commission_cents), 0) from public.store_payouts p where p.store_id = s.id and p.status <> 'cancelled' and p.created_at >= v_from and p.created_at < v_to) as commission,
      (select coalesce(sum(f.amount_cents), 0) from public.store_fees f where f.store_id = s.id and f.status = 'paid' and f.paid_at >= v_from and f.paid_at < v_to) as fees
    from public.stores s where s.slug not like 'loja-teste-qa-%'
  )
  select r.store_id, r.name, r.received::bigint, r.payouts::bigint, r.commission::bigint, r.fees::bigint, (r.received - r.payouts + r.fees)::bigint
  from r where r.received > 0 or r.payouts > 0 or r.fees > 0 order by 7 desc;
end; $$;

-- store_month_summary: 202611010046.
create or replace function public.store_month_summary(p_store_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := (date_trunc('month', p_month)::date)::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz := ((date_trunc('month', p_month) + interval '1 month')::date)::timestamp at time zone 'America/Sao_Paulo';
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'submitted', (select count(*) from public.applications where store_id = p_store_id and submitted_at >= v_from and submitted_at < v_to),
    'approved', (select count(*) from public.applications where store_id = p_store_id and submitted_at >= v_from and submitted_at < v_to and status in ('approved', 'sale_completed')),
    'sales', (select count(*) from public.sales where store_id = p_store_id and created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'sales_cents', (select coalesce(sum(sale_amount_cents), 0) from public.sales where store_id = p_store_id and created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'payouts_cents', (select coalesce(sum(amount_cents), 0) from public.store_payouts where store_id = p_store_id and status <> 'cancelled' and created_at >= v_from and created_at < v_to),
    'forms', (select count(*) from public.pre_applications where store_id = p_store_id and created_at >= v_from and created_at < v_to)
  );
end; $$;
