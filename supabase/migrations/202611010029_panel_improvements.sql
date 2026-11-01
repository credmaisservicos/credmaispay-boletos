-- Panel improvements (store and operator). New data lives in separate tables readable by operators,
-- so no store-writable table gains operator-only columns.

-- Platform notice (maintenance banner), service hours, and the "require 2FA for operators" switch.
alter table public.platform_settings
  add column notice_text text not null default '' check (length(notice_text) <= 300),
  add column notice_until timestamptz,
  add column hours_start smallint not null default 9 check (hours_start between 0 and 23),
  add column hours_end smallint not null default 18 check (hours_end between 1 and 24),
  add column hours_days smallint[] not null default '{1,2,3,4,5}' check (cardinality(hours_days) <= 7 and 0 <= all (hours_days) and 6 >= all (hours_days)),
  add column require_operator_mfa boolean not null default false;

create function public.set_platform_notice(p_text text, p_until timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(coalesce(p_text, '')) > 300 then raise exception 'notice too long' using errcode = '22023'; end if;
  update public.platform_settings set notice_text = trim(coalesce(p_text, '')), notice_until = p_until, updated_by = (select auth.uid()), updated_at = now() where singleton;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (null, (select auth.uid()), 'platform.notice_changed', jsonb_build_object('until', p_until, 'empty', trim(coalesce(p_text, '')) = ''));
end; $$;

create function public.set_service_hours(p_start integer, p_end integer, p_days integer[], p_require_mfa boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_start not between 0 and 23 or p_end not between 1 and 24 or p_end <= p_start or cardinality(coalesce(p_days, '{}')) > 7 then
    raise exception 'invalid hours' using errcode = '22023';
  end if;
  update public.platform_settings set hours_start = p_start, hours_end = p_end, hours_days = p_days::smallint[], require_operator_mfa = coalesce(p_require_mfa, false),
    updated_by = (select auth.uid()), updated_at = now() where singleton;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (null, (select auth.uid()), 'platform.hours_changed', jsonb_build_object('start', p_start, 'end', p_end, 'require_mfa', p_require_mfa));
end; $$;

-- Store controls kept by operators: temporary unblock of the setup-fee block and internal notes.
create table public.store_controls (
  store_id uuid primary key references public.stores(id),
  unblocked_until date,
  unblock_reason text check (unblock_reason is null or length(unblock_reason) <= 300),
  internal_notes text not null default '' check (length(internal_notes) <= 4000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.store_controls enable row level security;
revoke all on public.store_controls from anon, authenticated;
grant select on public.store_controls to authenticated;
create policy store_controls_operator_read on public.store_controls for select to authenticated using ((select private.is_operator()));

create or replace function private.store_is_blocked(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.store_fees f
    cross join public.platform_settings s
    where s.singleton and f.store_id = p_store_id and f.kind = 'setup' and f.status = 'open'
      and greatest(f.due_on, (f.created_at at time zone 'America/Sao_Paulo')::date) + s.setup_block_days
        < (now() at time zone 'America/Sao_Paulo')::date
  ) and not exists (
    select 1 from public.store_controls c
    where c.store_id = p_store_id and c.unblocked_until >= (now() at time zone 'America/Sao_Paulo')::date
  );
$$;

create function public.set_store_unblock(p_store_id uuid, p_until date, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'store not found' using errcode = '22023'; end if;
  if p_until is not null and (p_until < v_today or p_until > v_today + 30) then raise exception 'invalid date' using errcode = '22023'; end if;
  if p_until is not null and length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'reason required' using errcode = '22023'; end if;
  insert into public.store_controls (store_id, unblocked_until, unblock_reason, updated_by)
  values (p_store_id, p_until, nullif(trim(coalesce(p_reason, '')), ''), (select auth.uid()))
  on conflict (store_id) do update set unblocked_until = excluded.unblocked_until, unblock_reason = excluded.unblock_reason, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), case when p_until is null then 'store.unblock_ended' else 'store.unblocked' end, jsonb_build_object('until', p_until, 'reason', nullif(trim(coalesce(p_reason, '')), '')));
end; $$;

create function public.set_store_notes(p_store_id uuid, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'store not found' using errcode = '22023'; end if;
  if length(coalesce(p_notes, '')) > 4000 then raise exception 'notes too long' using errcode = '22023'; end if;
  insert into public.store_controls (store_id, internal_notes, updated_by) values (p_store_id, trim(coalesce(p_notes, '')), (select auth.uid()))
  on conflict (store_id) do update set internal_notes = excluded.internal_notes, updated_by = excluded.updated_by, updated_at = now();
end; $$;

-- Analysis aids (operator only): assignment, checklist, internal notes, reopen of a wrong rejection.
create table public.application_assignments (
  application_id uuid primary key,
  store_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  constraint application_assignments_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);
create table public.application_checklists (
  application_id uuid primary key,
  store_id uuid not null,
  items text[] not null default '{}' check (cardinality(items) <= 30),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint application_checklists_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);
create table public.application_notes (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  store_id uuid not null,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  constraint application_notes_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);
create index application_notes_application_idx on public.application_notes (application_id, created_at desc);
alter table public.application_assignments enable row level security;
alter table public.application_checklists enable row level security;
alter table public.application_notes enable row level security;
revoke all on public.application_assignments, public.application_checklists, public.application_notes from anon, authenticated;
grant select on public.application_assignments, public.application_checklists, public.application_notes to authenticated;
create policy application_assignments_operator_read on public.application_assignments for select to authenticated using ((select private.is_operator()));
create policy application_checklists_operator_read on public.application_checklists for select to authenticated using ((select private.is_operator()));
create policy application_notes_operator_read on public.application_notes for select to authenticated using ((select private.is_operator()));

create function public.assign_application(p_application_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if v_store is null then raise exception 'application not found' using errcode = '22023'; end if;
  if p_user_id is null then
    delete from public.application_assignments where application_id = p_application_id;
  else
    if not exists (select 1 from public.user_memberships where user_id = p_user_id and role = 'operator' and active and coalesce(operator_role, 'admin') in ('admin', 'analyst')) then
      raise exception 'assignee must be an active credit operator' using errcode = '22023';
    end if;
    insert into public.application_assignments (application_id, store_id, user_id, assigned_by) values (p_application_id, v_store, p_user_id, (select auth.uid()))
    on conflict (application_id) do update set user_id = excluded.user_id, assigned_by = excluded.assigned_by, assigned_at = now();
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'application.assigned', jsonb_build_object('user_id', p_user_id));
end; $$;

create function public.save_application_checklist(p_application_id uuid, p_items text[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if v_store is null then raise exception 'application not found' using errcode = '22023'; end if;
  if cardinality(coalesce(p_items, '{}')) > 30 or exists (select 1 from unnest(coalesce(p_items, '{}')) item where item !~ '^[a-z_]{2,40}$') then
    raise exception 'invalid items' using errcode = '22023';
  end if;
  insert into public.application_checklists (application_id, store_id, items, updated_by) values (p_application_id, v_store, coalesce(p_items, '{}'), (select auth.uid()))
  on conflict (application_id) do update set items = excluded.items, updated_by = excluded.updated_by, updated_at = now();
end; $$;

create function public.add_application_note(p_application_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if v_store is null then raise exception 'application not found' using errcode = '22023'; end if;
  if p_body is null or length(trim(p_body)) not between 1 and 2000 then raise exception 'invalid note' using errcode = '22023'; end if;
  insert into public.application_notes (application_id, store_id, author_id, body) values (p_application_id, v_store, (select auth.uid()), trim(p_body)) returning id into v_id;
  return v_id;
end; $$;

-- Reopens a rejection made by mistake (back to review, with the reason in the audit trail).
create function public.reopen_application(p_application_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_application public.applications;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'rejected' then raise exception 'only rejected applications can be reopened' using errcode = '22023'; end if;
  if v_application.updated_at < now() - interval '30 days' then raise exception 'rejection is too old to reopen' using errcode = '22023'; end if;
  update public.applications set status = 'in_review', updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.reopened', jsonb_build_object('reason', trim(p_reason)));
end; $$;

-- Manual credit limit per CPF (a warning in the analysis only; never blocks).
create table public.cpf_credit_limits (
  cpf text primary key check (cpf ~ '^\d{11}$'),
  limit_cents bigint not null check (limit_cents between 0 and 100000000),
  reason text check (reason is null or length(reason) <= 300),
  set_by uuid references auth.users(id) on delete set null,
  set_at timestamptz not null default now()
);
alter table public.cpf_credit_limits enable row level security;
revoke all on public.cpf_credit_limits from anon, authenticated;
grant select on public.cpf_credit_limits to authenticated;
create policy cpf_credit_limits_operator_read on public.cpf_credit_limits for select to authenticated using ((select private.is_operator()));

create function public.set_cpf_credit_limit(p_cpf text, p_limit_cents bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_cpf !~ '^\d{11}$' then raise exception 'invalid cpf' using errcode = '22023'; end if;
  if p_limit_cents is null then
    delete from public.cpf_credit_limits where cpf = v_cpf;
  else
    if p_limit_cents < 0 or p_limit_cents > 100000000 then raise exception 'invalid limit' using errcode = '22023'; end if;
    insert into public.cpf_credit_limits (cpf, limit_cents, reason, set_by) values (v_cpf, p_limit_cents, nullif(trim(coalesce(p_reason, '')), ''), (select auth.uid()))
    on conflict (cpf) do update set limit_cents = excluded.limit_cents, reason = excluded.reason, set_by = excluded.set_by, set_at = now();
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'credit_limit.changed', jsonb_build_object('cpf_end', right(v_cpf, 4), 'limit_cents', p_limit_cents));
end; $$;

-- Document review: the analyst flags an unreadable/invalid file; the store sees the note.
create table public.document_reviews (
  document_id uuid primary key references public.application_documents(id) on delete cascade,
  store_id uuid not null,
  application_id uuid not null,
  issue text not null check (length(trim(issue)) between 3 and 300),
  flagged_by uuid references auth.users(id) on delete set null,
  flagged_at timestamptz not null default now()
);
alter table public.document_reviews enable row level security;
revoke all on public.document_reviews from anon, authenticated;
grant select on public.document_reviews to authenticated;
create policy document_reviews_read on public.document_reviews for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

create function public.flag_document(p_document_id uuid, p_issue text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_document public.application_documents;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_document from public.application_documents where id = p_document_id;
  if not found then raise exception 'document not found' using errcode = '22023'; end if;
  if p_issue is null or trim(p_issue) = '' then
    delete from public.document_reviews where document_id = p_document_id;
  else
    if length(trim(p_issue)) not between 3 and 300 then raise exception 'invalid issue' using errcode = '22023'; end if;
    insert into public.document_reviews (document_id, store_id, application_id, issue, flagged_by)
    values (p_document_id, v_document.store_id, v_document.application_id, trim(p_issue), (select auth.uid()))
    on conflict (document_id) do update set issue = excluded.issue, flagged_by = excluded.flagged_by, flagged_at = now();
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_document.store_id, v_document.application_id, (select auth.uid()), 'document.flagged', jsonb_build_object('document_id', p_document_id, 'cleared', p_issue is null or trim(p_issue) = ''));
end; $$;

-- Store rating of the analysis service (1-5), once per application after a decision.
create table public.application_ratings (
  application_id uuid primary key,
  store_id uuid not null,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or length(comment) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint application_ratings_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);
alter table public.application_ratings enable row level security;
revoke all on public.application_ratings from anon, authenticated;
grant select on public.application_ratings to authenticated;
create policy application_ratings_read on public.application_ratings for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

create function public.rate_application(p_application_id uuid, p_rating integer, p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_application public.applications;
begin
  select * into v_application from public.applications where id = p_application_id;
  if not found or v_application.store_id is distinct from (select private.current_store_id()) then raise exception 'application not found' using errcode = '42501'; end if;
  if v_application.status not in ('approved', 'rejected', 'needs_information', 'sale_completed') then
    raise exception 'no decision yet' using errcode = '22023';
  end if;
  if p_rating not between 1 and 5 or length(coalesce(p_comment, '')) > 500 then raise exception 'invalid rating' using errcode = '22023'; end if;
  insert into public.application_ratings (application_id, store_id, rating, comment, created_by)
  values (p_application_id, v_application.store_id, p_rating, nullif(trim(coalesce(p_comment, '')), ''), (select auth.uid()));
exception when unique_violation then raise exception 'already rated' using errcode = '23505';
end; $$;

-- Failure history of the scheduled jobs (last 200 kept).
create table public.system_heartbeat_failures (
  id bigint generated always as identity primary key,
  job text not null,
  error text,
  created_at timestamptz not null default now()
);
alter table public.system_heartbeat_failures enable row level security;
revoke all on public.system_heartbeat_failures from anon, authenticated;
grant select on public.system_heartbeat_failures to authenticated;
create policy system_heartbeat_failures_operator_read on public.system_heartbeat_failures for select to authenticated using ((select private.is_operator()));

create or replace function public.record_heartbeat(p_job text, p_ok boolean, p_error text default null, p_details jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  insert into public.system_heartbeats (job, last_run_at, last_ok_at, last_error, details)
  values (p_job, now(), case when p_ok then now() end, case when p_ok then null else left(p_error, 200) end, coalesce(p_details, '{}'::jsonb))
  on conflict (job) do update set
    last_run_at = now(),
    last_ok_at = case when p_ok then now() else public.system_heartbeats.last_ok_at end,
    last_error = case when p_ok then null else left(p_error, 200) end,
    details = coalesce(p_details, '{}'::jsonb);
  if not p_ok then
    insert into public.system_heartbeat_failures (job, error) values (p_job, left(p_error, 200));
    delete from public.system_heartbeat_failures where id < (select min(id) from (select id from public.system_heartbeat_failures order by id desc limit 200) recent);
  end if;
end; $$;

-- Payout account changed -> operators and the store are notified (anti-fraud).
alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type in (
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message', 'store.payout_changed', 'document.flagged'
));

create function private.notify_payout_destination()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payout_destination is distinct from old.payout_destination or new.payout_method is distinct from old.payout_method then
    perform private.notify_operators(new.id, 'store.payout_changed', '/operador/lojas/' || new.id, null, jsonb_build_object('store', new.name));
    perform private.notify_store(new.id, 'store.payout_changed', '/loja/repasses', null, jsonb_build_object('store', new.name));
  end if;
  return new;
end; $$;
revoke all on function private.notify_payout_destination() from public;
create trigger stores_notify_payout_destination after update of payout_destination, payout_method on public.stores
  for each row execute function private.notify_payout_destination();

create function private.notify_document_flag()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify_store(new.store_id, 'document.flagged', '/loja/solicitacoes/' || new.application_id, new.application_id, jsonb_build_object('issue', new.issue));
  return new;
end; $$;
revoke all on function private.notify_document_flag() from public;
create trigger document_reviews_notify after insert or update of issue on public.document_reviews
  for each row execute function private.notify_document_flag();

-- 2FA reset for a user who lost the phone (admin only; audited). Sessions keep aal1 afterwards.
create function public.reset_user_mfa(p_user_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer; v_store uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_user_id = (select auth.uid()) then raise exception 'cannot reset your own factors here' using errcode = '22023'; end if;
  if not exists (select 1 from public.user_memberships where user_id = p_user_id) then raise exception 'user not found' using errcode = '22023'; end if;
  select store_id into v_store from public.user_memberships where user_id = p_user_id limit 1;
  delete from auth.mfa_factors where user_id = p_user_id;
  get diagnostics v_count = row_count;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (v_store, (select auth.uid()), 'user.mfa_reset', jsonb_build_object('target_user_id', p_user_id, 'factors', v_count));
  return v_count;
end; $$;

-- Recent sessions of a user (admin only): when, approximate IP and browser.
create function public.user_recent_sessions(p_user_id uuid)
returns table (created_at timestamptz, refreshed_at timestamptz, ip text, user_agent text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query select s.created_at, coalesce(s.refreshed_at::timestamptz, s.updated_at), host(s.ip), left(s.user_agent, 200)
    from auth.sessions s where s.user_id = p_user_id order by s.created_at desc limit 10;
end; $$;

-- Retry every failed payout in one go (finance/admin).
create function public.retry_failed_payouts()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_count integer := 0;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  for v_id in select id from public.store_payouts where status = 'failed' order by created_at limit 200 loop
    perform public.retry_store_payout(v_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $$;

do $$
declare f text;
begin
  foreach f in array array[
    'set_platform_notice(text, timestamptz)', 'set_service_hours(integer, integer, integer[], boolean)',
    'set_store_unblock(uuid, date, text)', 'set_store_notes(uuid, text)', 'assign_application(uuid, uuid)',
    'save_application_checklist(uuid, text[])', 'add_application_note(uuid, text)', 'reopen_application(uuid, text)',
    'set_cpf_credit_limit(text, bigint, text)', 'flag_document(uuid, text)', 'rate_application(uuid, integer, text)',
    'reset_user_mfa(uuid)', 'user_recent_sessions(uuid)', 'retry_failed_payouts()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
