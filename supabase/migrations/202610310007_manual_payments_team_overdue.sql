-- Manual write-off by the operator, store team management by the store admin, and
-- reminders after the due date (3 and 7 days late). Nothing here is applied remotely.
-- Fine and interest on late installments are not defined by the business yet: amounts stay unchanged.

-- 1. Manual write-off (baixa) by the operator ---------------------------------------------
-- For boletos registered by hand (no bank charge id) or payments received outside the bank.
create function public.mark_installment_paid(p_installment_id uuid, p_paid_on date, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_installment public.installments;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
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
  perform private.settle_installment(
    v_installment.id, (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', 'installment.paid_manual', (select auth.uid()),
    jsonb_build_object('method', 'manual', 'paid_on', p_paid_on, 'note', nullif(trim(p_note), ''))
  );
end;
$$;

create function public.mark_entry_paid(p_sale_id uuid, p_paid_on date, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.entry_status <> 'pending' then raise exception 'entry is not pending' using errcode = '22023'; end if;
  perform private.settle_entry(
    v_sale.id, (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', 'entry.paid_manual', (select auth.uid()),
    jsonb_build_object('method', 'manual', 'paid_on', p_paid_on, 'note', nullif(trim(p_note), ''))
  );
end;
$$;

-- 2. Store team managed by the store admin ------------------------------------------------
-- The store admin can only add staff (never admins or operators) to their own store and can
-- only deactivate staff of their own store; changing admins stays with the operator.
create function public.assign_store_staff(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid := (select private.current_store_id());
  v_existing public.user_memberships;
begin
  if v_store_id is null or not (select private.is_store_admin()) then
    raise exception 'store admin access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.stores where id = v_store_id and active) then
    raise exception 'active store required' using errcode = 'P0002';
  end if;
  select * into v_existing from public.user_memberships where user_id = p_user_id for update;
  if found and (v_existing.role <> 'store_staff' or v_existing.store_id is distinct from v_store_id) then
    raise exception 'user belongs to another store or role' using errcode = '23505';
  end if;
  insert into public.user_memberships (user_id, store_id, role, active)
  values (p_user_id, v_store_id, 'store_staff', true)
  on conflict (user_id) do update set active = true;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store_id, (select auth.uid()), 'store.member_assigned', jsonb_build_object('target_user_id', p_user_id, 'role', 'store_staff', 'by', 'store_admin'));
end;
$$;

create function public.set_store_staff_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid := (select private.current_store_id());
  v_membership public.user_memberships;
begin
  if v_store_id is null or not (select private.is_store_admin()) then
    raise exception 'store admin access required' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  select * into v_membership from public.user_memberships where user_id = p_user_id for update;
  if not found or v_membership.store_id is distinct from v_store_id or v_membership.role <> 'store_staff' then
    raise exception 'staff member not found' using errcode = 'P0002';
  end if;
  update public.user_memberships set active = coalesce(p_active, false) where user_id = p_user_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store_id, (select auth.uid()), 'store.member_status_changed', jsonb_build_object('target_user_id', p_user_id, 'active', p_active, 'by', 'store_admin'));
end;
$$;

-- Member e-mails: operators for any store, store admins for their own store only.
create or replace function public.store_member_emails(p_store_id uuid)
returns table (user_id uuid, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.is_operator())
    or ((select private.is_store_admin()) and p_store_id = (select private.current_store_id()))) then
    raise exception 'access denied' using errcode = '42501';
  end if;

  return query
  select membership.user_id, users.email::text
  from public.user_memberships as membership
  join auth.users as users on users.id = membership.user_id
  where membership.store_id = p_store_id;
end;
$$;

-- 3. Reminders after the due date ---------------------------------------------------------
alter table public.notification_jobs
  add column reminder_kind text not null default 'due' check (reminder_kind in ('due', 'overdue_3', 'overdue_7'));
alter table public.notification_jobs drop constraint notification_channel_once;
alter table public.notification_jobs add constraint notification_channel_kind_once unique (installment_id, channel, reminder_kind);

-- Called by the notification cron before claiming. Only schedules reminders whose date is today or
-- up to 2 days ago, so enabling this does not flood customers with reminders for old debts.
create function public.schedule_overdue_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_count integer;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on, reminder_kind)
  select i.store_id, i.id, channel.value, i.due_on + step.days, step.kind
  from public.installments as i
  cross join (values ('email'), ('whatsapp')) as channel(value)
  cross join (values (3, 'overdue_3'), (7, 'overdue_7')) as step(days, kind)
  where i.status in ('issued', 'sent', 'overdue')
    and i.boleto_url is not null
    and i.due_on + step.days between v_today - 2 and v_today
  on conflict (installment_id, channel, reminder_kind) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The claim now also returns the reminder kind so the message can say the boleto is late.
drop function public.claim_due_notification_jobs(text[], integer);
create function public.claim_due_notification_jobs(p_channels text[], p_limit integer default 25)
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
    join public.installments as i on i.id = j.installment_id and i.store_id = j.store_id
    where j.status = 'scheduled'
      and j.scheduled_on <= (now() at time zone 'America/Sao_Paulo')::date
      and j.channel = any(p_channels)
      and i.status in ('issued', 'sent', 'overdue')
      and i.boleto_url is not null
    order by j.scheduled_on, j.created_at
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    for update of j skip locked
  ), claimed as (
    update public.notification_jobs as j
    set status = 'sending', attempts = j.attempts + 1, updated_at = now()
    from candidates as c
    where j.id = c.id
    returning j.id, j.channel, j.installment_id, j.store_id, j.reminder_kind
  )
  select c.id, c.channel, cu.email, cu.phone, cu.full_name,
    i.due_on, i.amount_cents, i.boleto_url, i.digitable_line, a.protocol, c.reminder_kind
  from claimed as c
  join public.installments as i on i.id = c.installment_id and i.store_id = c.store_id
  join public.sales as s on s.id = i.sale_id and s.store_id = i.store_id
  join public.applications as a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers as cu on cu.id = a.customer_id and cu.store_id = a.store_id;
end;
$$;

revoke all on function public.mark_installment_paid(uuid, date, text) from public, anon;
revoke all on function public.mark_entry_paid(uuid, date, text) from public, anon;
revoke all on function public.assign_store_staff(uuid) from public, anon;
revoke all on function public.set_store_staff_active(uuid, boolean) from public, anon;
revoke all on function public.store_member_emails(uuid) from public, anon;
revoke all on function public.schedule_overdue_reminders() from public, anon, authenticated;
revoke all on function public.claim_due_notification_jobs(text[], integer) from public, anon, authenticated;

grant execute on function public.mark_installment_paid(uuid, date, text) to authenticated;
grant execute on function public.mark_entry_paid(uuid, date, text) to authenticated;
grant execute on function public.assign_store_staff(uuid) to authenticated;
grant execute on function public.set_store_staff_active(uuid, boolean) to authenticated;
grant execute on function public.store_member_emails(uuid) to authenticated;
grant execute on function public.schedule_overdue_reminders() to service_role;
grant execute on function public.claim_due_notification_jobs(text[], integer) to service_role;
