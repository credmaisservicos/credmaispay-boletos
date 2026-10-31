-- (1) A store whose setup fee is unpaid more than N days (default 7) after its due date is blocked
--     (user decision, 2026-10-31: "atraso de pagamento do setup bloqueia após 7 dias"). Blocked
--     stores keep reading their data and paying the fee, but cannot register customers, proposals
--     or sales. Paying the setup unblocks automatically.
-- (2) WhatsApp belongs to the crediário owner (operator) only: phones that receive alerts of new
--     applications are stored in platform settings.

alter table public.platform_settings
  add column setup_block_days smallint not null default 7 check (setup_block_days between 0 and 90),
  add column operator_alert_phones text not null default '' check (operator_alert_phones ~ '^[0-9,]*$' and length(operator_alert_phones) <= 200);

-- Stores read platform settings (policy platform_settings_store_read); the alert phones are operator data.
revoke select on public.platform_settings from authenticated;
grant select (singleton, default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps,
  commission_rate_bps, monthly_fee_cents, monthly_fee_due_day, setup_fee_cents, trial_days, setup_block_days,
  updated_by, updated_at) on public.platform_settings to authenticated;

create function private.store_is_blocked(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.store_fees f
    cross join public.platform_settings s
    where s.singleton and f.store_id = p_store_id and f.kind = 'setup' and f.status = 'open'
      and f.due_on + s.setup_block_days < (now() at time zone 'America/Sao_Paulo')::date
  );
$$;

-- Readable by the store itself and by operators (used by the panel to show the block screen).
create function public.store_billing_block(p_store_id uuid default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_store uuid := coalesce(p_store_id, (select private.current_store_id()));
begin
  if v_store is null then return false; end if;
  if not (select private.is_operator()) and v_store is distinct from (select private.current_store_id()) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  return private.store_is_blocked(v_store);
end;
$$;

create function private.assert_store_not_blocked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.store_is_blocked(new.store_id) then
    raise exception 'store blocked: setup fee overdue' using errcode = 'P0001', hint = 'store_blocked';
  end if;
  return new;
end;
$$;

create trigger customers_block_check before insert on public.customers
  for each row execute function private.assert_store_not_blocked();
create trigger applications_block_check before insert on public.applications
  for each row execute function private.assert_store_not_blocked();
create trigger sales_block_check before insert on public.sales
  for each row execute function private.assert_store_not_blocked();

-- Settings: fees now also carry the block grace period.
drop function public.set_platform_fees(integer, bigint, bigint, integer);
create function public.set_platform_fees(p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint, p_trial_days integer, p_setup_block_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_commission_rate_bps is null or p_commission_rate_bps not between 0 and 10000
    or p_monthly_fee_cents is null or p_monthly_fee_cents not between 0 and 10000000
    or p_setup_fee_cents is null or p_setup_fee_cents not between 0 and 10000000
    or p_trial_days is null or p_trial_days not between 0 and 365
    or p_setup_block_days is null or p_setup_block_days not between 0 and 90 then
    raise exception 'invalid fee settings' using errcode = '22023';
  end if;
  update public.platform_settings
  set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
      setup_fee_cents = p_setup_fee_cents, trial_days = p_trial_days, setup_block_days = p_setup_block_days,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;

create function public.set_operator_alert_phones(p_phones text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text := regexp_replace(coalesce(p_phones, ''), '[^0-9,]', '', 'g');
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(v_clean) > 200 then raise exception 'too many phones' using errcode = '22023'; end if;
  update public.platform_settings set operator_alert_phones = v_clean, updated_by = (select auth.uid()), updated_at = now() where singleton;
end;
$$;

-- Operator-only read of the alert phones (column is no longer granted to authenticated).
create function public.operator_alert_phones()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) and (select auth.role()) <> 'service_role' then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  return (select s.operator_alert_phones from public.platform_settings s where s.singleton);
end;
$$;

revoke all on function private.store_is_blocked(uuid) from public;
revoke all on function private.assert_store_not_blocked() from public;
revoke all on function public.store_billing_block(uuid) from public, anon;
revoke all on function public.set_platform_fees(integer, bigint, bigint, integer, integer) from public, anon;
revoke all on function public.set_operator_alert_phones(text) from public, anon;
revoke all on function public.operator_alert_phones() from public, anon;
grant execute on function public.store_billing_block(uuid) to authenticated;
grant execute on function public.set_platform_fees(integer, bigint, bigint, integer, integer) to authenticated;
grant execute on function public.set_operator_alert_phones(text) to authenticated;
grant execute on function public.operator_alert_phones() to authenticated, service_role;

-- (3) Alert queue: every submitted application (new or resubmitted after a request for information)
--     becomes a pending WhatsApp alert for the operator; the authenticated cron sends it.
create table public.operator_whatsapp_alerts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  application_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts smallint not null default 0,
  last_error_code text check (length(last_error_code) <= 80),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint operator_alerts_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);
create index operator_whatsapp_alerts_pending_idx on public.operator_whatsapp_alerts (status, created_at) where status in ('pending', 'sending');
alter table public.operator_whatsapp_alerts enable row level security;
revoke all on public.operator_whatsapp_alerts from anon, authenticated;
grant select on public.operator_whatsapp_alerts to authenticated;
create policy operator_whatsapp_alerts_read on public.operator_whatsapp_alerts for select to authenticated using ((select private.is_operator()));

create function private.queue_operator_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.event_type = 'application.submitted' and new.application_id is not null then
    insert into public.operator_whatsapp_alerts (store_id, application_id) values (new.store_id, new.application_id);
  end if;
  return new;
end;
$$;

create trigger audit_events_queue_operator_alert after insert on public.audit_events
  for each row execute function private.queue_operator_alert();

create function public.claim_operator_alerts(p_limit integer default 10)
returns table (alert_id uuid, application_id uuid, protocol text, store_name text, customer_first_name text,
  sale_amount_cents bigint, installment_count integer, customer_waiting boolean, resubmitted boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  -- An alert stuck in "sending" for 15 minutes has an unknown result: mark failed, never resend.
  update public.operator_whatsapp_alerts set status = 'failed', last_error_code = 'delivery_result_unknown'
  where status = 'sending' and created_at < now() - interval '15 minutes';
  return query
  with claimed as (
    update public.operator_whatsapp_alerts o
    set status = 'sending', attempts = o.attempts + 1
    where o.id in (
      select x.id from public.operator_whatsapp_alerts x where x.status = 'pending'
      order by x.created_at limit least(greatest(coalesce(p_limit, 10), 1), 50) for update skip locked
    )
    returning o.id, o.application_id, o.store_id
  )
  select c.id, c.application_id, a.protocol, st.name, split_part(cu.full_name, ' ', 1),
    a.proposed_sale_amount_cents, a.proposed_installment_count, a.customer_waiting,
    exists (select 1 from public.application_decisions d where d.application_id = a.id and d.action = 'needs_information')
  from claimed c
  join public.applications a on a.id = c.application_id
  join public.stores st on st.id = c.store_id
  join public.customers cu on cu.id = a.customer_id;
end;
$$;

create function public.finish_operator_alert(p_alert_id uuid, p_sent boolean, p_error_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.operator_whatsapp_alerts
  set status = case when p_sent then 'sent' else 'failed' end, sent_at = case when p_sent then now() else null end,
      last_error_code = case when p_sent then null else left(coalesce(p_error_code, 'send_failed'), 80) end
  where id = p_alert_id and status = 'sending';
end;
$$;

revoke all on function private.queue_operator_alert() from public;
revoke all on function public.claim_operator_alerts(integer) from public, anon, authenticated;
revoke all on function public.finish_operator_alert(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_operator_alerts(integer) to service_role;
grant execute on function public.finish_operator_alert(uuid, boolean, text) to service_role;
