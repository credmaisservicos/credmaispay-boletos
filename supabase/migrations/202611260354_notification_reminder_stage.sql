-- Keep the template stage chosen when a job was scheduled, across retries and policy edits.
alter table public.notification_jobs
  add column reminder_stage smallint check (reminder_stage between 1 and 3);

-- Existing jobs can only be mapped from the policy effective at migration time.
update public.notification_jobs j
set reminder_stage = least(coalesce(array_position(s.overdue_reminder_days, substring(j.reminder_kind from 9)::integer), 1), 3)
from public.platform_settings s
where s.singleton and j.status in ('scheduled', 'sending') and j.reminder_kind like 'overdue\_%' escape '\';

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
    select i.due_on - v_settings.reminder_days_before as on_date, 'before_' || v_settings.reminder_days_before as kind, null::smallint as stage
    where v_settings.reminder_days_before > 0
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
    select ai.due_on - v_settings.reminder_days_before as on_date, 'before_' || v_settings.reminder_days_before as kind, null::smallint as stage
    where v_settings.reminder_days_before > 0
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

drop function public.claim_due_notification_jobs(text[], integer, boolean);
create function public.claim_due_notification_jobs(p_channels text[],p_limit integer default 25,p_pix boolean default false)
returns table(job_id uuid,channel text,customer_email text,customer_phone text,customer_name text,
  due_on date,amount_cents bigint,boleto_url text,digitable_line text,protocol text,reminder_kind text,pay_token text,late_fee_bps integer,late_interest_monthly_bps integer,reminder_stage smallint)
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_pix boolean := coalesce(p_pix,false); v_ids uuid[]; v_cpf text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
  if p_channels is null or cardinality(p_channels) = 0
    or exists(select 1 from unnest(p_channels) channels(value) where value not in ('email','whatsapp')) then
    raise exception 'invalid notification channels' using errcode = '22023'; end if;
  update public.notification_jobs set status = 'failed',last_error_code = 'delivery_result_unknown',updated_at = now()
    where status = 'sending' and updated_at < now() - interval '15 minutes';
  with candidates as (
    select j.id from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id and i.store_id = j.store_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
    left join public.agreements ag on ag.id = ai.agreement_id
    left join public.sales sx on sx.id = coalesce(i.sale_id,ag.sale_id)
    where j.status = 'scheduled' and j.scheduled_on <= v_today and j.channel = any(p_channels) and (
      (i.id is not null and i.status in ('issued','sent','overdue') and i.boleto_url is not null)
      or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is not null)
      or (v_pix and j.scheduled_on >= v_today - 2 and sx.status = 'active' and (
        (i.id is not null and i.status in ('scheduled','issued','sent','overdue') and i.boleto_url is null)
        or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is null))))
    order by j.scheduled_on,j.created_at limit least(greatest(coalesce(p_limit,25),1),100) for update of j skip locked
  ), claimed as (
    update public.notification_jobs j set status = 'sending',attempts = j.attempts + 1,updated_at = now()
      from candidates c where j.id = c.id returning j.id
  ) select array_agg(c.id) into v_ids from claimed c;
  for v_cpf in
    select distinct cu.cpf from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids) order by cu.cpf
  loop perform pg_advisory_xact_lock(hashtextextended(v_cpf,0)); end loop;
  return query
    select j.id,j.channel,cu.email,cu.phone,cu.full_name,coalesce(i.due_on,ai.due_on),coalesce(i.amount_cents,ai.amount_cents),
      coalesce(i.boleto_url,ai.boleto_url),coalesce(i.digitable_line,ai.digitable_line),a.protocol,j.reminder_kind,
      case when v_pix then private.issue_payment_link(s.id,'reminder') end,
      s.late_fee_bps,s.late_interest_monthly_bps,j.reminder_stage
    from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids);
end; $$;
revoke all on function public.claim_due_notification_jobs(text[], integer, boolean) from public, anon, authenticated;
grant execute on function public.claim_due_notification_jobs(text[], integer, boolean) to service_role;

notify pgrst, 'reload schema';
