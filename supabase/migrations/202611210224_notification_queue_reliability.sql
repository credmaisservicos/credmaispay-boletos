-- Track delivery per channel. Retry only explicit failures; uncertain sends are terminal.
create table public.customer_notice_deliveries (
  notice_id uuid not null references public.customer_notices(id) on delete cascade,
  channel text not null check (channel in ('push', 'whatsapp')),
  status text not null default 'pending' check (status in ('pending', 'sending', 'retry', 'sent', 'failed', 'unknown')),
  attempt_count smallint not null default 0 check (attempt_count between 0 and 3),
  claimed_at timestamptz,
  completed_at timestamptz,
  next_attempt_at timestamptz,
  last_error text check (last_error is null or length(last_error) <= 80),
  primary key (notice_id, channel)
);
create index customer_notice_deliveries_attention_idx on public.customer_notice_deliveries(status, claimed_at)
  where status in ('sending', 'retry', 'failed', 'unknown');
alter table public.customer_notice_deliveries enable row level security;
revoke all on public.customer_notice_deliveries from public, anon, authenticated;

-- Preserve recent legacy claims as uncertain; never resend an unprovable historical outcome.
insert into public.customer_notice_deliveries (notice_id, channel, status, attempt_count, claimed_at, completed_at, last_error)
select n.id, ch.channel, 'unknown', 1, n.delivered_at, n.delivered_at, 'legacy_claim_outcome_unknown'
from public.customer_notices n cross join lateral (values ('push'), ('whatsapp')) as ch(channel)
where n.delivered_at is not null and n.created_at > now() - interval '2 days'
  and (ch.channel = 'push' or n.kind = 'preapproval')
on conflict do nothing;

alter table public.push_due_reminders
  add column status text not null default 'unknown' check (status in ('sending', 'retry', 'sent', 'failed', 'unknown')),
  add column attempt_count smallint not null default 0 check (attempt_count between 0 and 3),
  add column claimed_at timestamptz,
  add column completed_at timestamptz,
  add column next_attempt_at timestamptz,
  add column last_error text check (last_error is null or length(last_error) <= 80);
create index push_due_reminders_attention_idx on public.push_due_reminders(status, claimed_at)
  where status in ('sending', 'retry', 'failed', 'unknown');

create or replace function public.claim_customer_notices(p_limit integer default 100)
returns table (id uuid, cpf text, kind text, details jsonb, push boolean, first_name text, whatsapp_phone text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.customer_notice_deliveries d set status = 'unknown', completed_at = now(), last_error = 'claim_timeout'
  where d.status = 'sending' and d.claimed_at < now() - interval '1 hour';

  insert into public.customer_notice_deliveries (notice_id, channel)
  select n.id, 'push' from public.customer_notices n
  where n.delivered_at is null and n.created_at > now() - interval '2 days'
    and exists (select 1 from public.push_subscriptions p where p.area = 'customer' and p.customer_cpf = n.cpf)
    and not exists (select 1 from public.contact_optouts o where o.cpf = n.cpf and o.channel = 'all')
  union all
  select n.id, 'whatsapp' from public.customer_notices n
  where n.delivered_at is null and n.kind = 'preapproval' and n.created_at > now() - interval '2 days'
    and exists (select 1 from public.customers c where c.cpf = n.cpf and nullif(trim(c.phone), '') is not null)
    and not exists (select 1 from public.contact_optouts o where o.cpf = n.cpf and o.channel in ('whatsapp', 'all'))
  on conflict do nothing;

  return query
    with picked as (
      select d.notice_id, d.channel from public.customer_notice_deliveries d
      join public.customer_notices n on n.id = d.notice_id
      where n.created_at > now() - interval '2 days'
        and ((d.channel = 'push'
              and exists (select 1 from public.push_subscriptions p where p.area = 'customer' and p.customer_cpf = n.cpf)
              and not exists (select 1 from public.contact_optouts o where o.cpf = n.cpf and o.channel = 'all'))
          or (d.channel = 'whatsapp' and n.kind = 'preapproval'
              and exists (select 1 from public.customers cu where cu.cpf = n.cpf and nullif(trim(cu.phone), '') is not null)
              and not exists (select 1 from public.contact_optouts o where o.cpf = n.cpf and o.channel in ('whatsapp', 'all'))))
        and (d.status = 'pending' or (d.status = 'retry' and d.next_attempt_at <= now() and d.attempt_count < 3))
      order by n.created_at, d.notice_id, d.channel
      limit greatest(1, least(coalesce(p_limit, 100), 500)) for update of d skip locked
    ), claimed as (
      update public.customer_notice_deliveries d set status = 'sending', attempt_count = d.attempt_count + 1,
        claimed_at = now(), completed_at = null, next_attempt_at = null, last_error = null
      from picked p where d.notice_id = p.notice_id and d.channel = p.channel
      returning d.notice_id, d.channel
    ), grouped as (
      select c.notice_id, bool_or(c.channel = 'push') as push, bool_or(c.channel = 'whatsapp') as whatsapp
      from claimed c group by c.notice_id
    )
    select n.id, n.cpf, n.kind, n.details, g.push,
      (select split_part(trim(cu.full_name), ' ', 1) from public.customers cu where cu.cpf = n.cpf order by cu.updated_at desc limit 1),
      case when g.whatsapp then
        (select cu.phone from public.customers cu where cu.cpf = n.cpf order by cu.updated_at desc limit 1)
      end
    from grouped g join public.customer_notices n on n.id = g.notice_id;
end; $$;
revoke all on function public.claim_customer_notices(integer) from public, anon, authenticated;
grant execute on function public.claim_customer_notices(integer) to service_role;

create function public.finish_customer_notice_delivery(p_notice_id uuid, p_channel text, p_outcome text, p_error text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_channel not in ('push', 'whatsapp') or p_outcome not in ('sent', 'retry', 'failed', 'unknown') then
    raise exception 'invalid delivery outcome' using errcode = '22023';
  end if;
  v_status := case when p_outcome = 'retry' then 'retry' when p_outcome in ('sent', 'unknown') then p_outcome else 'failed' end;
  update public.customer_notice_deliveries d set
    status = case when p_outcome = 'retry' and d.attempt_count >= 3 then 'failed' else v_status end,
    completed_at = case when p_outcome = 'retry' and d.attempt_count < 3 then null else now() end,
    next_attempt_at = case when p_outcome = 'retry' and d.attempt_count < 3 then now() + interval '15 minutes' end,
    last_error = case when p_outcome = 'sent' then null else left(coalesce(p_error, p_outcome), 80) end
  where d.notice_id = p_notice_id and d.channel = p_channel and d.status = 'sending';
  if not found then return false; end if;
  update public.customer_notices n set delivered_at = now()
  where n.id = p_notice_id and not exists (
    select 1 from public.customer_notice_deliveries d where d.notice_id = n.id and d.status in ('pending', 'sending', 'retry')
  );
  return true;
end; $$;
revoke all on function public.finish_customer_notice_delivery(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.finish_customer_notice_delivery(uuid, text, text, text) to service_role;

create function public.claim_push_due_reminder_jobs(p_limit integer default 200)
returns table (installment_id uuid, cpf text, kind text, due_on date, amount_cents bigint, store_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.push_due_reminders r set status = 'unknown', completed_at = now(), last_error = 'claim_timeout'
  where r.status = 'sending' and r.claimed_at < now() - interval '1 hour';
  return query
    with due as (
      select i.id as installment_id, c.cpf,
        case when i.due_on = v_today then 'due_today' else 'due_' || coalesce(pref.days_before, 3)::text end as kind,
        i.due_on, i.amount_cents, st.name as store_name
      from public.installments i
      join public.sales s on s.id = i.sale_id
      join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id
      join public.stores st on st.id = i.store_id
      left join public.customer_push_preferences pref on pref.cpf = c.cpf
      left join public.push_due_reminders r on r.installment_id = i.id
        and r.kind = case when i.due_on = v_today then 'due_today' else 'due_' || coalesce(pref.days_before, 3)::text end
      where i.due_on in (v_today, v_today + 1, v_today + 3, v_today + 7)
        and i.due_on = v_today + case when i.due_on = v_today then 0 else coalesce(pref.days_before, 3) end
        and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null
        and exists (select 1 from public.push_subscriptions p where p.area = 'customer' and p.customer_cpf = c.cpf)
        and not exists (select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel = 'all')
        and (r.installment_id is null or (r.status = 'retry' and r.next_attempt_at <= now() and r.attempt_count < 3))
        and (i.due_on = v_today or not exists (select 1 from public.push_due_reminders old
          where old.installment_id = i.id and old.kind <> 'due_today' and old.kind <> ('due_' || coalesce(pref.days_before, 3)::text)))
      order by i.due_on, i.id
      limit greatest(1, least(coalesce(p_limit, 200), 1000))
    ), claimed as (
      insert into public.push_due_reminders (installment_id, kind, status, attempt_count, claimed_at)
      select due.installment_id, due.kind, 'sending', 1, now() from due
      on conflict (installment_id, kind) do update set status = 'sending',
        attempt_count = public.push_due_reminders.attempt_count + 1, claimed_at = now(), completed_at = null,
        next_attempt_at = null, last_error = null
      where public.push_due_reminders.status = 'retry' and public.push_due_reminders.next_attempt_at <= now()
        and public.push_due_reminders.attempt_count < 3
      returning installment_id, push_due_reminders.kind
    )
    select due.installment_id, due.cpf, due.kind, due.due_on, due.amount_cents, due.store_name
    from due join claimed using (installment_id, kind);
end; $$;
revoke all on function public.claim_push_due_reminder_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_push_due_reminder_jobs(integer) to service_role;

create function public.finish_push_due_reminder(p_installment_id uuid, p_kind text, p_outcome text, p_error text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_kind not in ('due_1', 'due_3', 'due_7', 'due_today') or p_outcome not in ('sent', 'retry', 'failed', 'unknown') then
    raise exception 'invalid delivery outcome' using errcode = '22023';
  end if;
  update public.push_due_reminders r set
    status = case when p_outcome = 'retry' and r.attempt_count < 3 then 'retry'
      when p_outcome = 'retry' then 'failed' else p_outcome end,
    completed_at = case when p_outcome = 'retry' and r.attempt_count < 3 then null else now() end,
    next_attempt_at = case when p_outcome = 'retry' and r.attempt_count < 3 then now() + interval '15 minutes' end,
    last_error = case when p_outcome = 'sent' then null else left(coalesce(p_error, p_outcome), 80) end
  where r.installment_id = p_installment_id and r.kind = p_kind and r.status = 'sending';
  return found;
end; $$;
revoke all on function public.finish_push_due_reminder(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.finish_push_due_reminder(uuid, text, text, text) to service_role;

-- The health RPC returns aggregate counts only; no customer or provider payload leaves the database.
create or replace function public.system_health()
returns table (check_key text, item_count bigint)
language plpgsql stable security definer set search_path = '' as $$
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
  select 'customer_notices_failed', count(*) from public.customer_notice_deliveries d join public.customer_notices n on n.id = d.notice_id
    where d.status in ('failed', 'unknown') and n.created_at > now() - interval '7 days'
  union all
  select 'customer_notices_stuck', count(*) from public.customer_notice_deliveries d join public.customer_notices n on n.id = d.notice_id
    where d.status = 'sending' and d.claimed_at < now() - interval '1 hour' and n.created_at > now() - interval '7 days'
  union all
  select 'push_due_failed', count(*) from public.push_due_reminders where status in ('failed', 'unknown') and created_at > now() - interval '7 days'
  union all
  select 'push_due_stuck', count(*) from public.push_due_reminders where status = 'sending' and claimed_at < now() - interval '1 hour' and created_at > now() - interval '7 days'
  union all
  select 'payments_review', count(*) from public.audit_events where event_type in ('payment.needs_review', 'payment.amount_mismatch') and created_at > now() - interval '7 days'
  union all
  select 'payments_unknown_charge', count(*) from private.reconciliation_items() x where x.kind = 'unknown_charge'
  union all
  select 'payments_duplicate', count(*) from private.reconciliation_items() x where x.kind = 'duplicate_payment'
  union all
  select 'stores_blocked', count(*) from public.stores s where s.active and private.store_is_blocked(s.id);
end; $$;
