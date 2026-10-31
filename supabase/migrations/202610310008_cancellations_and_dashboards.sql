-- Cancellations and database-side summaries. PostgREST caps responses at max_rows (1000 by
-- default), so totals are aggregated here instead of summing rows in the app. Not applied remotely.

alter table public.sales drop constraint sales_entry_status_check;
alter table public.sales add constraint sales_entry_status_check
  check (entry_status in ('not_required', 'pending', 'paid', 'cancelled'));

-- 1. Cancellations ------------------------------------------------------------------------
-- Before the sale: the store (own store) or the operator cancels the proposal, with a reason.
create function public.cancel_application(p_application_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_is_operator boolean := (select private.is_operator());
  v_store_id uuid := (select private.current_store_id());
begin
  if not v_is_operator and v_store_id is null then raise exception 'access denied' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then
    raise exception 'reason required' using errcode = '22023';
  end if;
  select * into v_application from public.applications
  where id = p_application_id and (v_is_operator or store_id = v_store_id)
  for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status not in ('draft', 'submitted', 'in_review', 'needs_information', 'approved') then
    raise exception 'application cannot be cancelled' using errcode = '22023';
  end if;
  update public.applications set status = 'cancelled', updated_at = now() where id = v_application.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, v_application.id, (select auth.uid()), 'application.cancelled',
    jsonb_build_object('reason', trim(p_reason), 'previous_status', v_application.status, 'by', case when v_is_operator then 'operator' else 'store' end));
end;
$$;

-- After the sale: only the operator cancels. Paid installments and their payouts are kept;
-- open installments, pending reminders and a pending entry are cancelled.
create function public.cancel_sale(p_sale_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_cancelled integer;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then
    raise exception 'reason required' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.status <> 'active' then raise exception 'sale is not active' using errcode = '22023'; end if;

  update public.notification_jobs set status = 'cancelled', updated_at = now()
  where status = 'scheduled' and installment_id in (
    select id from public.installments where sale_id = v_sale.id and status not in ('paid', 'cancelled')
  );
  update public.installments set status = 'cancelled' where sale_id = v_sale.id and status not in ('paid', 'cancelled');
  get diagnostics v_cancelled = row_count;
  update public.sales
  set status = 'cancelled', entry_status = case when entry_status = 'pending' then 'cancelled' else entry_status end
  where id = v_sale.id;
  update public.applications set status = 'cancelled', updated_at = now() where id = v_sale.application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'sale.cancelled',
    jsonb_build_object('reason', trim(p_reason), 'sale_id', v_sale.id, 'cancelled_installments', v_cancelled));
end;
$$;

create function public.cancel_installment(p_installment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_installment public.installments;
  v_application_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then
    raise exception 'reason required' using errcode = '22023';
  end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status in ('paid', 'cancelled') then raise exception 'installment already paid or cancelled' using errcode = '22023'; end if;
  update public.notification_jobs set status = 'cancelled', updated_at = now() where installment_id = v_installment.id and status = 'scheduled';
  update public.installments set status = 'cancelled' where id = v_installment.id;
  select application_id into v_application_id from public.sales where id = v_installment.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'installment.cancelled',
    jsonb_build_object('reason', trim(p_reason), 'installment_id', v_installment.id, 'installment_number', v_installment.installment_number));
end;
$$;

-- 2. Summaries ------------------------------------------------------------------------------
-- Store users always get their own store; operators get one store or all (p_store_id null).
create function private.summary_store_scope(p_store_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select private.is_operator()) then return p_store_id; end if;
  if (select private.current_store_id()) is null then raise exception 'access denied' using errcode = '42501'; end if;
  return (select private.current_store_id());
end;
$$;

create function public.billing_summary(p_store_id uuid default null)
returns table (bucket text, installment_count bigint, amount_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  return query
  with scoped as (
    select i.status, i.due_on, i.amount_cents, i.boleto_url
    from public.installments i
    where (v_scope is null and (select private.is_operator())) or i.store_id = v_scope
  ), buckets as (
    select 'open'::text as b, s.amount_cents from scoped s where s.status not in ('paid', 'cancelled')
    union all select 'overdue', s.amount_cents from scoped s where s.status not in ('paid', 'cancelled') and s.due_on < v_today
    union all select 'week', s.amount_cents from scoped s where s.status not in ('paid', 'cancelled') and s.due_on between v_today and v_today + 7
    union all select 'no_boleto', s.amount_cents from scoped s where s.status = 'scheduled' and s.boleto_url is null
    union all select 'paid', s.amount_cents from scoped s where s.status = 'paid'
    union all select 'all', s.amount_cents from scoped s
  )
  select labels.b, count(buckets.amount_cents), coalesce(sum(buckets.amount_cents), 0)::bigint
  from (values ('open'), ('overdue'), ('week'), ('no_boleto'), ('paid'), ('all')) as labels(b)
  left join buckets on buckets.b = labels.b
  group by labels.b;
end;
$$;

create function public.payout_summary(p_store_id uuid default null)
returns table (status text, payout_count bigint, amount_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
begin
  return query
  select labels.s, count(p.id), coalesce(sum(p.amount_cents), 0)::bigint
  from (values ('pending'), ('processing'), ('completed'), ('failed')) as labels(s)
  left join public.store_payouts p on p.status = labels.s
    and ((v_scope is null and (select private.is_operator())) or p.store_id = v_scope)
  group by labels.s;
end;
$$;

-- Per-store management indicators for the operator, for proposals/sales/receipts since p_since.
-- Balances (open, overdue, payouts to send) are current, not limited to the period.
create function public.operator_dashboard(p_since date)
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
    select s.store_id, sum(s.entry_cents) as entry_cents
    from public.sales s where s.entry_status = 'paid' and s.entry_paid_at >= v_since group by s.store_id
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
    coalesce(received.share_cents, 0)::bigint,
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

create index if not exists installments_paid_at_idx on public.installments (paid_at) where status = 'paid';
create index if not exists audit_events_store_created_idx on public.audit_events (store_id, created_at desc);
create index if not exists audit_events_created_idx on public.audit_events (created_at desc);

revoke all on function private.summary_store_scope(uuid) from public;
revoke all on function public.cancel_application(uuid, text) from public, anon;
revoke all on function public.cancel_sale(uuid, text) from public, anon;
revoke all on function public.cancel_installment(uuid, text) from public, anon;
revoke all on function public.billing_summary(uuid) from public, anon;
revoke all on function public.payout_summary(uuid) from public, anon;
revoke all on function public.operator_dashboard(date) from public, anon;

grant execute on function public.cancel_application(uuid, text) to authenticated;
grant execute on function public.cancel_sale(uuid, text) to authenticated;
grant execute on function public.cancel_installment(uuid, text) to authenticated;
grant execute on function public.billing_summary(uuid) to authenticated;
grant execute on function public.payout_summary(uuid) to authenticated;
grant execute on function public.operator_dashboard(date) to authenticated;
