-- Collection ladder: besides the configured "days before" reminder, customers also get one the day
-- before the due date (e.g. 3 days before and 1 day before). 0 still turns the early reminders off.
create or replace function private.before_reminder_days(p_days integer)
returns integer[] language sql immutable set search_path = '' as $$
  select case when p_days > 1 then array[p_days, 1] when p_days = 1 then array[1] else '{}'::integer[] end;
$$;
revoke all on function private.before_reminder_days(integer) from public, anon, authenticated;

create or replace function public.schedule_overdue_reminders(p_pix boolean default false)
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
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select * into v_settings from public.platform_settings where singleton;
  -- Only dates from today back to 2 days ago: changing the schedule never floods old debts.
  insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on, reminder_kind, reminder_stage)
  select i.store_id, i.id, channel.value, step.on_date, step.kind, step.stage
  from public.installments as i
  cross join (values ('email'), ('whatsapp')) as channel(value)
  cross join lateral (
    select i.due_on - b as on_date, 'before_' || b as kind, null::smallint as stage
    from unnest(private.before_reminder_days(v_settings.reminder_days_before)) as b
    union all
    select i.due_on + d, 'overdue_' || d, least(n, 3)::smallint from unnest(v_settings.overdue_reminder_days) with ordinality as steps(d, n)
  ) as step
  where i.status in ('issued', 'sent', 'overdue', 'scheduled')
    and (i.boleto_url is not null or coalesce(p_pix, false))
    and step.on_date between v_today - 2 and v_today
  on conflict do nothing;
  get diagnostics v_count = row_count;

  insert into public.notification_jobs (store_id, agreement_installment_id, channel, scheduled_on, reminder_kind, reminder_stage)
  select ai.store_id, ai.id, channel.value, step.on_date, step.kind, step.stage
  from public.agreement_installments as ai
  join public.agreements as ag on ag.id = ai.agreement_id and ag.status = 'active'
  cross join (values ('email'), ('whatsapp')) as channel(value)
  cross join lateral (
    select ai.due_on - b as on_date, 'before_' || b as kind, null::smallint as stage
    from unnest(private.before_reminder_days(v_settings.reminder_days_before)) as b
    union all
    select ai.due_on + d, 'overdue_' || d, least(n, 3)::smallint from unnest(v_settings.overdue_reminder_days) with ordinality as steps(d, n)
  ) as step
  where ai.status = 'open'
    and (ai.boleto_url is not null or coalesce(p_pix, false))
    and step.on_date between v_today - 2 and v_today
  on conflict do nothing;
  get diagnostics v_more = row_count;
  return v_count + v_more;
end;
$$;

-- Suggested ladder after the due date: 1, 3, 7, 15 and 30 days. Only an untouched default policy is
-- moved; a ladder an operator already customized stays as it is.
update public.platform_settings set overdue_reminder_days = '{1,3,7,15,30}'
where singleton and overdue_reminder_days = '{3,7}';
