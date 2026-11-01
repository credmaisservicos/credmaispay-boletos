-- Reminders for agreement installments: same schedule, channels and claim as regular installments.
-- A job targets either an installment or an agreement installment.

alter table public.notification_jobs alter column installment_id drop not null;
alter table public.notification_jobs add column agreement_installment_id uuid references public.agreement_installments(id);
alter table public.notification_jobs add constraint notification_jobs_one_target
  check ((installment_id is null) <> (agreement_installment_id is null));
create unique index notification_jobs_agreement_kind_once
  on public.notification_jobs (agreement_installment_id, channel, reminder_kind) where agreement_installment_id is not null;

-- Due-date reminders when an agreement installment is created (sent once it has a boleto).
create function private.schedule_agreement_due_reminders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notification_jobs (store_id, agreement_installment_id, channel, scheduled_on, reminder_kind)
  select new.store_id, new.id, channel, new.due_on, 'due'
  from (values ('email'), ('whatsapp')) as channels(channel)
  on conflict do nothing;
  return new;
end;
$$;
create trigger agreement_installments_due_reminders after insert on public.agreement_installments
  for each row execute function private.schedule_agreement_due_reminders();

-- Paid or cancelled agreement installments stop their pending reminders.
create function private.cancel_agreement_installment_reminders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'open' and old.status = 'open' then
    update public.notification_jobs set status = 'cancelled', updated_at = now()
    where agreement_installment_id = new.id and status = 'scheduled';
  end if;
  return new;
end;
$$;
create trigger agreement_installments_cancel_reminders after update of status on public.agreement_installments
  for each row execute function private.cancel_agreement_installment_reminders();

revoke all on function private.schedule_agreement_due_reminders() from public;
revoke all on function private.cancel_agreement_installment_reminders() from public;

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
  v_more integer;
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
  on conflict do nothing;
  get diagnostics v_count = row_count;

  insert into public.notification_jobs (store_id, agreement_installment_id, channel, scheduled_on, reminder_kind)
  select ai.store_id, ai.id, channel.value, step.on_date, step.kind
  from public.agreement_installments as ai
  join public.agreements as ag on ag.id = ai.agreement_id and ag.status = 'active'
  cross join (values ('email'), ('whatsapp')) as channel(value)
  cross join lateral (
    select ai.due_on - v_settings.reminder_days_before as on_date, 'before_' || v_settings.reminder_days_before as kind
    where v_settings.reminder_days_before > 0
    union all
    select ai.due_on + d, 'overdue_' || d from unnest(v_settings.overdue_reminder_days) as d
  ) as step
  where ai.status = 'open'
    and ai.boleto_url is not null
    and step.on_date between v_today - 2 and v_today
  on conflict do nothing;
  get diagnostics v_more = row_count;
  return v_count + v_more;
end;
$$;

create or replace function public.claim_due_notification_jobs(p_channels text[], p_limit integer default 25)
returns table (
  job_id uuid, channel text, customer_email text, customer_phone text, customer_name text,
  due_on date, amount_cents bigint, boleto_url text, digitable_line text, protocol text, reminder_kind text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_channels is null or cardinality(p_channels) = 0
    or exists (select 1 from unnest(p_channels) as channels(value) where value not in ('email', 'whatsapp')) then
    raise exception 'invalid notification channels' using errcode = '22023';
  end if;

  update public.notification_jobs
  set status = 'failed', last_error_code = 'delivery_result_unknown', updated_at = now()
  where status = 'sending' and updated_at < now() - interval '15 minutes';

  return query
  with candidates as (
    select j.id
    from public.notification_jobs as j
    left join public.installments as i on i.id = j.installment_id and i.store_id = j.store_id
    left join public.agreement_installments as ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
    left join public.agreements as ag on ag.id = ai.agreement_id
    where j.status = 'scheduled'
      and j.scheduled_on <= (now() at time zone 'America/Sao_Paulo')::date
      and j.channel = any(p_channels)
      and (
        (i.id is not null and i.status in ('issued', 'sent', 'overdue') and i.boleto_url is not null)
        or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is not null)
      )
    order by j.scheduled_on, j.created_at
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    for update of j skip locked
  ), claimed as (
    update public.notification_jobs as j
    set status = 'sending', attempts = j.attempts + 1, updated_at = now()
    from candidates as c
    where j.id = c.id
    returning j.id, j.channel, j.installment_id, j.agreement_installment_id, j.store_id, j.reminder_kind
  )
  select c.id, c.channel, cu.email, cu.phone, cu.full_name,
    coalesce(i.due_on, ai.due_on), coalesce(i.amount_cents, ai.amount_cents),
    coalesce(i.boleto_url, ai.boleto_url), coalesce(i.digitable_line, ai.digitable_line), a.protocol, c.reminder_kind
  from claimed as c
  left join public.installments as i on i.id = c.installment_id
  left join public.agreement_installments as ai on ai.id = c.agreement_installment_id
  left join public.agreements as ag on ag.id = ai.agreement_id
  join public.sales as s on s.id = coalesce(i.sale_id, ag.sale_id) and s.store_id = c.store_id
  join public.applications as a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers as cu on cu.id = a.customer_id and cu.store_id = a.store_id;
end;
$$;
