-- Wave 8: LGPD requests from the customer app with legal deadline and alerts, anonymization after retention,
-- document access log, write-off of losses (accounting mark; the debt stays collectable), agreement discount cap,
-- settings change history, per-store commission and monthly fee, ending sessions remotely, alerts on sensitive
-- actions, CPF identity links (same person, different CPF) and "I don't recognize this purchase".

-- Notifications without a store (platform-wide alerts) and the new event types.
alter table public.user_notifications alter column store_id drop not null;
alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information', 'payout.created',
  'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled', 'support.message', 'store.payout_changed',
  'document.flagged', 'collection.promise_broken', 'upload.received', 'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided', 'announcement.new',
  'task.due', 'material.new', 'approval.expiring', 'agreement.proposal_accepted', 'application.transferred', 'board.post',
  'customer.rating', 'lgpd.request', 'lgpd.due', 'sensitive.action', 'customer.unrecognized']));

-- Platform-level security log (settings changes, sessions ended, anonymizations).
create table public.security_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid references auth.users(id),
  event_type text not null check (length(event_type) between 3 and 60),
  store_id uuid references public.stores(id),
  target_user_id uuid,
  details jsonb not null default '{}'::jsonb
);
create index security_events_created_idx on public.security_events (created_at desc);
create index security_events_store_idx on public.security_events (store_id, created_at desc);
alter table public.security_events enable row level security;
revoke all on public.security_events from anon, authenticated;
grant select on public.security_events to authenticated;
create policy security_events_read on public.security_events for select to authenticated
  using ((select private.is_operator()) or (store_id = (select private.current_store_id()) and (select private.is_store_admin())));

-- Operator admins are told about sensitive actions (never the person who did it).
create function private.notify_operator_admins(p_store_id uuid, p_application_id uuid, p_actor uuid, p_event text, p_href text, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  select m.user_id, p_store_id, p_application_id, p_event, p_href, coalesce(p_details, '{}'::jsonb)
  from public.user_memberships m
  where m.role = 'operator' and m.active and m.operator_role = 'admin' and m.user_id is distinct from p_actor
$$;
revoke all on function private.notify_operator_admins(uuid, uuid, uuid, text, text, jsonb) from public;

create function private.alert_sensitive_audit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_type in ('installment.paid_manual', 'installment.cancelled', 'installment.written_off', 'store.fees_changed') then
    perform private.notify_operator_admins(new.store_id, new.application_id, new.actor_id, 'sensitive.action', '/operador/seguranca',
      jsonb_build_object('action', new.event_type) || coalesce(new.details, '{}'::jsonb));
  end if;
  return new;
end $$;
create trigger audit_events_alert_sensitive after insert on public.audit_events for each row execute function private.alert_sensitive_audit();

create function private.alert_security_event() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify_operator_admins(new.store_id, null, new.actor_id, 'sensitive.action', '/operador/seguranca',
    jsonb_build_object('action', new.event_type));
  return new;
end $$;
create trigger security_events_alert after insert on public.security_events for each row execute function private.alert_security_event();

-- Settings change history: one row per update with the changed keys (from → to).
create function private.log_platform_settings_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_old jsonb := to_jsonb(old) - 'updated_at' - 'updated_by'; v_new jsonb := to_jsonb(new) - 'updated_at' - 'updated_by'; v_diff jsonb;
begin
  select jsonb_object_agg(e.key, jsonb_build_object('de', v_old -> e.key, 'para', e.value)) into v_diff
  from jsonb_each(v_new) e where (v_old -> e.key) is distinct from e.value;
  if v_diff is not null then
    insert into public.security_events (actor_id, event_type, details) values ((select auth.uid()), 'settings.changed', v_diff);
  end if;
  return new;
end $$;
create trigger platform_settings_log_change after update on public.platform_settings for each row execute function private.log_platform_settings_change();

-- LGPD: requests from the customer app, legal deadline (15 days) and daily alert while due.
alter table public.lgpd_requests alter column created_by drop not null;
alter table public.lgpd_requests add column source text not null default 'operador' check (source in ('operador', 'cliente'));
alter table public.lgpd_requests add column due_on date;
update public.lgpd_requests set due_on = (created_at at time zone 'America/Sao_Paulo')::date + 15;
alter table public.lgpd_requests alter column due_on set default ((now() at time zone 'America/Sao_Paulo')::date + 15);
alter table public.lgpd_requests alter column due_on set not null;
alter table public.lgpd_requests add column alerted_on date;
alter table public.lgpd_requests add constraint lgpd_requests_creator check (source = 'cliente' or created_by is not null);
create index lgpd_requests_cpf_idx on public.lgpd_requests (cpf, created_at desc);

create function public.customer_lgpd_request(p_token text, p_kind text, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_store uuid; v_name text;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_kind is null or p_kind not in ('exclusao', 'acesso', 'correcao', 'revogacao') or length(coalesce(p_note, '')) > 2000 then return 'invalid'; end if;
  if exists (select 1 from public.lgpd_requests where cpf = v_cpf and kind = p_kind and status = 'open') then return 'exists'; end if;
  if (select count(*) from public.lgpd_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 5 then return 'too_many'; end if;
  insert into public.lgpd_requests (cpf, kind, channel, note, source) values (v_cpf, p_kind, 'app do cliente', nullif(trim(coalesce(p_note, '')), ''), 'cliente');
  select store_id, full_name into v_store, v_name from public.customers where cpf = v_cpf order by updated_at desc limit 1;
  insert into public.user_notifications (user_id, store_id, event_type, href, details)
  select m.user_id, v_store, 'lgpd.request', '/operador/lgpd', jsonb_build_object('kind', p_kind, 'name', v_name)
  from public.user_memberships m where m.role = 'operator' and m.active;
  return 'ok';
end $$;
revoke all on function public.customer_lgpd_request(text, text, text) from public;
grant execute on function public.customer_lgpd_request(text, text, text) to anon, authenticated;

create function public.customer_lgpd_requests(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'created_at', r.created_at,
      'due_on', r.due_on, 'resolved_at', r.resolved_at, 'resolution', r.resolution) order by r.created_at desc)
    from public.lgpd_requests r where r.cpf = v_cpf), '[]'::jsonb);
end $$;
revoke all on function public.customer_lgpd_requests(text) from public;
grant execute on function public.customer_lgpd_requests(text) to anon, authenticated;

create function public.notify_lgpd_due() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with due as (
    update public.lgpd_requests r set alerted_on = v_today
    where r.status = 'open' and r.due_on <= v_today + 3 and (r.alerted_on is null or r.alerted_on < v_today)
    returning r.kind, r.due_on
  )
  insert into public.user_notifications (user_id, store_id, event_type, href, details)
  select m.user_id, null, 'lgpd.due', '/operador/lgpd', jsonb_build_object('kind', d.kind, 'due_on', d.due_on, 'overdue', d.due_on < v_today)
  from due d cross join public.user_memberships m where m.role = 'operator' and m.active and m.operator_role = 'admin';
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.notify_lgpd_due() from public, anon, authenticated;
grant execute on function public.notify_lgpd_due() to service_role;

-- Anonymization: only without open debt or a request in progress, and after the retention period when there were sales.
-- The CPF stays to link the financial records the law requires to keep; personal data and contacts are removed.
alter table public.platform_settings add column lgpd_retention_years smallint not null default 5 check (lgpd_retention_years between 1 and 20);

create function public.anonymize_customer(p_cpf text, p_request_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_years integer; v_last timestamptz; v_rows integer;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_cpf is null or p_cpf !~ '^[0-9]{11}$' then return 'invalid'; end if;
  if not exists (select 1 from public.customers where cpf = p_cpf) then return 'not_found'; end if;
  if exists (
    select 1 from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where c.cpf = p_cpf and s.status <> 'cancelled' and i.status not in ('paid', 'cancelled')
  ) or exists (
    select 1 from public.agreements g join public.sales s on s.id = g.sale_id join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where c.cpf = p_cpf and g.status = 'active'
  ) then return 'open_debt'; end if;
  if exists (
    select 1 from public.applications a join public.customers c on c.id = a.customer_id
    where c.cpf = p_cpf and a.status in ('submitted', 'in_review', 'approved')
      and not exists (select 1 from public.sales s where s.application_id = a.id)
  ) then return 'in_progress'; end if;
  select lgpd_retention_years into v_years from public.platform_settings where singleton;
  select greatest(max(s.created_at), max(i.paid_at)) into v_last
  from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  left join public.installments i on i.sale_id = s.id where c.cpf = p_cpf;
  if v_last is not null and v_last > now() - make_interval(years => coalesce(v_years, 5)) then return 'retention'; end if;

  update public.customers set full_name = 'Titular anonimizado', birth_date = null, phone = '', email = '', postal_code = null,
    address_line = null, address_number = null, address_complement = null, neighborhood = null, city = null, state = null,
    occupation = null, monthly_income_cents = null, updated_at = now()
  where cpf = p_cpf;
  get diagnostics v_rows = row_count;
  delete from public.customer_references where customer_id in (select id from public.customers where cpf = p_cpf);
  delete from public.store_customer_notes where customer_id in (select id from public.customers where cpf = p_cpf);
  delete from public.customer_sessions where cpf = p_cpf;
  delete from public.customer_passkeys where cpf = p_cpf;
  update public.customer_requests set customer_name = 'Titular anonimizado', message = '[anonimizado]', response = null where cpf = p_cpf;
  if p_request_id is not null then
    update public.lgpd_requests set status = 'done', resolution = 'Dados pessoais anonimizados.', resolved_at = now() where id = p_request_id and cpf = p_cpf;
  end if;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'lgpd.anonymized', jsonb_build_object('records', v_rows, 'request_id', p_request_id));
  return 'ok';
end $$;
revoke all on function public.anonymize_customer(text, uuid) from public, anon;
grant execute on function public.anonymize_customer(text, uuid) to authenticated;

-- Document access log for one request (store sees its team by e-mail and "CredMaisPay" for the operator).
create function public.application_document_access(p_application_id uuid)
returns table (accessed_at timestamptz, document_type text, actor text, actor_kind text)
language plpgsql stable security definer set search_path = '' as $$
declare v_operator boolean := (select private.is_operator());
begin
  if not exists (
    select 1 from public.applications a where a.id = p_application_id
      and (v_operator or (a.store_id = (select private.current_store_id()) and ((select private.store_sees_all()) or a.created_by = (select auth.uid()))))
  ) then raise exception 'access denied' using errcode = '42501'; end if;
  return query
  select e.created_at, e.details ->> 'document_type',
    case when m.role = 'operator' and not v_operator then 'CredMaisPay' else coalesce(u.email::text, 'Usuário removido') end,
    case when m.role = 'operator' then 'operator' else 'store' end
  from public.audit_events e
  left join auth.users u on u.id = e.actor_id
  left join lateral (select um.role from public.user_memberships um where um.user_id = e.actor_id limit 1) m on true
  where e.application_id = p_application_id and e.event_type = 'document.accessed'
  order by e.created_at desc limit 200;
end $$;
revoke all on function public.application_document_access(uuid) from public, anon;
grant execute on function public.application_document_access(uuid) to authenticated;

-- Write-off: accounting mark on installments overdue for 90+ days. The debt is not forgiven (it stays open and
-- collectable); reports show it apart from the portfolio. A later payment counts as recovered loss.
alter table public.installments add column written_off_at timestamptz;
alter table public.installments add column write_off_reason text check (write_off_reason is null or length(write_off_reason) <= 300);

create function public.write_off_installment(p_installment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_installment public.installments; v_application_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status in ('paid', 'cancelled') or v_installment.written_off_at is not null then raise exception 'installment closed or already written off' using errcode = '22023'; end if;
  if v_installment.due_on > v_today - 90 then raise exception 'installment must be 90 days overdue' using errcode = '22023'; end if;
  update public.installments set written_off_at = now(), write_off_reason = trim(p_reason) where id = v_installment.id;
  select application_id into v_application_id from public.sales where id = v_installment.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'installment.written_off',
    jsonb_build_object('reason', trim(p_reason), 'installment_id', v_installment.id, 'installment_number', v_installment.installment_number, 'amount_cents', v_installment.amount_cents));
end $$;
revoke all on function public.write_off_installment(uuid, text) from public, anon;
grant execute on function public.write_off_installment(uuid, text) to authenticated;

create function public.write_off_summary(p_from date, p_to date)
returns table (written_off_count bigint, written_off_cents bigint, open_cents bigint, recovered_count bigint, recovered_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select count(*) filter (where (i.written_off_at at time zone 'America/Sao_Paulo')::date between p_from and p_to),
    coalesce(sum(i.amount_cents) filter (where (i.written_off_at at time zone 'America/Sao_Paulo')::date between p_from and p_to), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')), 0)::bigint,
    count(*) filter (where i.status = 'paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to),
    coalesce(sum(coalesce(i.paid_amount_cents, i.amount_cents)) filter (where i.status = 'paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to), 0)::bigint
  from public.installments i where i.written_off_at is not null;
end $$;
revoke all on function public.write_off_summary(date, date) from public, anon;
grant execute on function public.write_off_summary(date, date) to authenticated;

-- Agreement discount cap (share of late charges) for non-admin operators. Customers accepting a proposal
-- already checked at creation are not blocked.
alter table public.platform_settings add column agreement_max_discount_bps integer not null default 10000 check (agreement_max_discount_bps between 0 and 10000);

create function private.check_agreement_discount() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_max integer;
begin
  if not (select private.is_operator()) or (select private.operator_can('admin')) then return new; end if;
  select agreement_max_discount_bps into v_max from public.platform_settings where singleton;
  if tg_table_name = 'agreement_proposals' then
    if new.discount_bps > v_max then raise exception 'discount above the allowed maximum' using errcode = '22023'; end if;
  elsif tg_op = 'INSERT' or new.discount_cents is distinct from old.discount_cents then
    if new.discount_cents::numeric * 10000 > v_max::numeric * new.late_charges_cents + 5000 then
      raise exception 'discount above the allowed maximum' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
create trigger agreements_check_discount before insert or update on public.agreements for each row execute function private.check_agreement_discount();
create trigger agreement_proposals_check_discount before insert on public.agreement_proposals for each row execute function private.check_agreement_discount();

create function public.set_agreement_max_discount(p_bps integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_bps is null or p_bps not between 0 and 10000 then raise exception 'invalid value' using errcode = '22023'; end if;
  update public.platform_settings set agreement_max_discount_bps = p_bps, updated_by = (select auth.uid()), updated_at = now() where singleton;
end $$;
revoke all on function public.set_agreement_max_discount(integer) from public, anon;
grant execute on function public.set_agreement_max_discount(integer) to authenticated;

-- Per-store commission and monthly fee (null = platform default; fee 0 = exempt). A new fee only applies from the day it is set.
alter table public.stores add column commission_rate_bps integer check (commission_rate_bps is null or commission_rate_bps between 0 and 10000);
alter table public.stores add column monthly_fee_cents bigint check (monthly_fee_cents is null or monthly_fee_cents >= 0);
alter table public.stores add column monthly_fee_since date;

create or replace function private.set_sale_commission() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select coalesce(st.commission_rate_bps, s.commission_rate_bps) into new.commission_rate_bps
  from public.platform_settings s left join public.stores st on st.id = new.store_id where s.singleton;
  new.commission_rate_bps := coalesce(new.commission_rate_bps, 0);
  new.commission_cents := round(new.sale_amount_cents::numeric * new.commission_rate_bps / 10000)::bigint;
  return new;
end $$;

create or replace function public.generate_monthly_fees() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_setup integer := 0;
  v_monthly integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_settings from public.platform_settings where singleton;

  if coalesce(v_settings.setup_fee_cents, 0) > 0 then
    insert into public.store_fees (store_id, kind, reference_month, amount_cents, due_on)
    select st.id, 'setup', st.billing_start_on, v_settings.setup_fee_cents, st.billing_start_on
    from public.stores st
    where st.active and st.billing_start_on <= v_today
    on conflict do nothing;
    get diagnostics v_setup = row_count;
  end if;

  insert into public.store_fees (store_id, kind, reference_month, amount_cents, due_on)
  select st.id, 'monthly', p.period_start, coalesce(st.monthly_fee_cents, v_settings.monthly_fee_cents), p.period_start
  from public.stores st
  cross join lateral (
    select (st.billing_start_on + make_interval(months => k))::date as period_start
    from generate_series(0, 600) as k
  ) p
  where st.active and st.billing_start_on <= v_today and p.period_start <= v_today
    and coalesce(st.monthly_fee_cents, v_settings.monthly_fee_cents, 0) > 0
    and (st.monthly_fee_since is null or p.period_start >= st.monthly_fee_since)
  on conflict do nothing;
  get diagnostics v_monthly = row_count;

  return v_setup + v_monthly;
end $$;

create function public.set_store_fees(p_store_id uuid, p_commission_rate_bps integer, p_monthly_fee_cents bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_store public.stores;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if (p_commission_rate_bps is not null and p_commission_rate_bps not between 0 and 10000) or (p_monthly_fee_cents is not null and p_monthly_fee_cents < 0) then
    raise exception 'invalid value' using errcode = '22023';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  if v_store.commission_rate_bps is not distinct from p_commission_rate_bps and v_store.monthly_fee_cents is not distinct from p_monthly_fee_cents then return; end if;
  update public.stores set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
    monthly_fee_since = case when v_store.monthly_fee_cents is distinct from p_monthly_fee_cents then (now() at time zone 'America/Sao_Paulo')::date else monthly_fee_since end
  where id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.fees_changed', jsonb_build_object(
    'commission_from', v_store.commission_rate_bps, 'commission_to', p_commission_rate_bps,
    'monthly_fee_from', v_store.monthly_fee_cents, 'monthly_fee_to', p_monthly_fee_cents));
end $$;
revoke all on function public.set_store_fees(uuid, integer, bigint) from public, anon;
grant execute on function public.set_store_fees(uuid, integer, bigint) to authenticated;

-- Effective commission and monthly fee of the signed-in store (store pages show its own terms).
create function public.store_effective_fees() returns table (commission_rate_bps integer, monthly_fee_cents bigint)
language sql stable security definer set search_path = '' as $$
  select coalesce(st.commission_rate_bps, s.commission_rate_bps), coalesce(st.monthly_fee_cents, s.monthly_fee_cents)
  from public.platform_settings s join public.stores st on st.id = (select private.current_store_id()) where s.singleton
$$;
revoke all on function public.store_effective_fees() from public, anon;
grant execute on function public.store_effective_fees() to authenticated;

-- End every session of a user (sign-in again required; an access token already issued lasts until it expires).
-- Operator admins: anyone. Store admins: members of their own store.
create function public.end_user_sessions(p_user_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_count integer;
begin
  if p_user_id is null then raise exception 'user required' using errcode = '22023'; end if;
  if (select private.operator_can('admin')) then
    select m.store_id into v_store from public.user_memberships m where m.user_id = p_user_id limit 1;
  elsif (select private.is_store_admin()) and exists (
    select 1 from public.user_memberships m where m.user_id = p_user_id and m.store_id = (select private.current_store_id()) and m.role in ('store_admin', 'store_staff')
  ) then
    v_store := (select private.current_store_id());
  else
    raise exception 'access denied' using errcode = '42501';
  end if;
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics v_count = row_count;
  insert into public.security_events (actor_id, event_type, store_id, target_user_id, details)
  values ((select auth.uid()), 'sessions.ended', v_store, p_user_id, jsonb_build_object('sessions', v_count));
  return v_count;
end $$;
revoke all on function public.end_user_sessions(uuid) from public, anon;
grant execute on function public.end_user_sessions(uuid) to authenticated;

-- CPF identity links: the operator marks two CPFs as the same person so a debt under one shows on the other.
create table public.cpf_identity_links (
  id uuid primary key default gen_random_uuid(),
  cpf_a text not null check (cpf_a ~ '^[0-9]{11}$'),
  cpf_b text not null check (cpf_b ~ '^[0-9]{11}$'),
  reason text not null check (length(trim(reason)) between 3 and 300),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  constraint cpf_identity_links_order check (cpf_a < cpf_b),
  constraint cpf_identity_links_unique unique (cpf_a, cpf_b)
);
create index cpf_identity_links_b_idx on public.cpf_identity_links (cpf_b);
alter table public.cpf_identity_links enable row level security;
revoke all on public.cpf_identity_links from anon, authenticated;
grant select, insert, delete on public.cpf_identity_links to authenticated;
create policy cpf_identity_links_read on public.cpf_identity_links for select to authenticated using ((select private.is_operator()));
create policy cpf_identity_links_insert on public.cpf_identity_links for insert to authenticated
  with check ((select private.operator_can('credit')) and created_by = (select auth.uid()));
create policy cpf_identity_links_delete on public.cpf_identity_links for delete to authenticated using ((select private.operator_can('admin')));

-- "I don't recognize this purchase": new request kind (needs the purchase) with an alert to operator admins.
alter table public.customer_requests drop constraint customer_requests_kind_check;
alter table public.customer_requests add constraint customer_requests_kind_check check (kind = any (array['renegociacao', 'segunda_via',
  'atualizar_dados', 'duvida', 'outro', 'mudar_vencimento', 'cancelamento', 'comprovante', 'golpe', 'nao_reconheco']));

create or replace function public.customer_create_request(p_token text, p_kind text, p_sale_id uuid, p_message text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_store uuid; v_name text; v_id uuid;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_kind not in ('renegociacao', 'segunda_via', 'atualizar_dados', 'duvida', 'outro', 'mudar_vencimento', 'cancelamento', 'comprovante', 'golpe', 'nao_reconheco')
    or p_message is null or length(trim(p_message)) not between 3 and 2000 or (p_kind = 'nao_reconheco' and p_sale_id is null) then return 'invalid'; end if;
  if (select count(*) from public.customer_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 10 then return 'too_many'; end if;
  if p_sale_id is not null then
    select s.store_id into v_store from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = p_sale_id and c.cpf = v_cpf;
    if v_store is null then return 'invalid'; end if;
  end if;
  select full_name into v_name from public.customers where cpf = v_cpf order by updated_at desc limit 1;
  insert into public.customer_requests (cpf, customer_name, store_id, sale_id, kind, message) values (v_cpf, v_name, v_store, p_sale_id, p_kind, trim(p_message)) returning id into v_id;
  insert into public.user_notifications (user_id, store_id, event_type, href, details)
  select m.user_id, coalesce(v_store, (select store_id from public.customers where cpf = v_cpf order by updated_at desc limit 1)),
    case when p_kind = 'nao_reconheco' then 'customer.unrecognized' else 'customer.request' end, '/operador/atendimentos', jsonb_build_object('kind', p_kind, 'name', v_name)
  from public.user_memberships m where m.role = 'operator' and m.active;
  return 'ok';
end $$;
