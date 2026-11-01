-- 1. Approval validity default (days) set by admins.
-- 2. Documents requested on a "needs information" decision (the store form asks only for them).
-- 3. Reminder texts per overdue stage, payment confirmation and welcome (portal link) messages.
-- 4. Payment confirmation queue (installments and agreement installments paid).
-- 5. Broken promises: operators are notified when a promise date passes and the sale is still late.
-- 6. Phone upload sessions (QR code): the customer or clerk takes the photos on the phone.
-- 7. Customer verification by code sent to the phone or e-mail after approval.

-- 1 -------------------------------------------------------------------------------------------------
alter table public.platform_settings add column approval_valid_days smallint not null default 7 check (approval_valid_days between 1 and 30);
grant select (approval_valid_days) on public.platform_settings to authenticated;

create function public.set_approval_validity(p_days integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_days not between 1 and 30 then raise exception 'invalid days' using errcode = '22023'; end if;
  update public.platform_settings set approval_valid_days = p_days, updated_by = (select auth.uid()), updated_at = now() where singleton;
end; $$;

-- 2 -------------------------------------------------------------------------------------------------
alter table public.application_decisions add column requested_documents text[] not null default '{}'
  check (requested_documents <@ array['identity', 'address', 'bank_statement', 'income', 'other']::text[]);

create function public.set_requested_documents(p_application_id uuid, p_types text[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_decision uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select id into v_decision from public.application_decisions where application_id = p_application_id order by created_at desc limit 1;
  if v_decision is null or not exists (select 1 from public.application_decisions where id = v_decision and action = 'needs_information') then
    raise exception 'last decision is not a request for information' using errcode = '22023';
  end if;
  update public.application_decisions set requested_documents = coalesce(p_types, '{}') where id = v_decision;
end; $$;

-- 3 -------------------------------------------------------------------------------------------------
alter table public.message_templates drop constraint message_templates_key_check;
alter table public.message_templates add constraint message_templates_key_check check (key in (
  'email_reminder', 'email_overdue', 'whatsapp_reminder', 'whatsapp_overdue',
  'email_overdue_2', 'whatsapp_overdue_2', 'email_overdue_3', 'whatsapp_overdue_3',
  'email_paid', 'whatsapp_paid', 'email_welcome', 'whatsapp_welcome'
));
create or replace function public.save_message_template(p_key text, p_subject text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_key not in ('email_reminder', 'email_overdue', 'whatsapp_reminder', 'whatsapp_overdue', 'email_overdue_2', 'whatsapp_overdue_2',
    'email_overdue_3', 'whatsapp_overdue_3', 'email_paid', 'whatsapp_paid', 'email_welcome', 'whatsapp_welcome') then
    raise exception 'invalid key' using errcode = '22023';
  end if;
  if p_body is null then
    delete from public.message_templates where key = p_key;
  else
    if length(trim(p_body)) not between 20 and 4000 then raise exception 'invalid body' using errcode = '22023'; end if;
    if p_key like 'email_%' and (p_subject is null or length(trim(p_subject)) not between 3 and 200) then raise exception 'subject required' using errcode = '22023'; end if;
    insert into public.message_templates (key, subject, body, updated_by)
    values (p_key, case when p_key like 'email_%' then trim(p_subject) end, trim(p_body), (select auth.uid()))
    on conflict (key) do update set subject = excluded.subject, body = excluded.body, updated_by = excluded.updated_by, updated_at = now();
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'message.template_saved', jsonb_build_object('key', p_key, 'reset', p_body is null));
end; $$;

-- 4 -------------------------------------------------------------------------------------------------
create table public.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  installment_id uuid references public.installments(id) on delete cascade,
  agreement_installment_id uuid references public.agreement_installments(id) on delete cascade,
  channel text not null check (channel in ('email', 'whatsapp')),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'expired')),
  last_error_code text check (length(last_error_code) <= 100),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  check ((installment_id is null) <> (agreement_installment_id is null))
);
create index payment_receipts_pending_idx on public.payment_receipts (status, created_at) where status in ('pending', 'sending');
alter table public.payment_receipts enable row level security;
revoke all on public.payment_receipts from anon, authenticated;
grant select on public.payment_receipts to authenticated;
create policy payment_receipts_operator_read on public.payment_receipts for select to authenticated using ((select private.is_operator()));

create function private.queue_payment_receipt()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    insert into public.payment_receipts (store_id, installment_id, agreement_installment_id, channel)
    select new.store_id, case when tg_table_name = 'installments' then new.id end, case when tg_table_name = 'agreement_installments' then new.id end, channel
    from unnest(array['email', 'whatsapp']) as channel;
  end if;
  return new;
end; $$;
revoke all on function private.queue_payment_receipt() from public;
create trigger installments_payment_receipt after update of status on public.installments for each row execute function private.queue_payment_receipt();
create trigger agreement_installments_payment_receipt after update of status on public.agreement_installments for each row execute function private.queue_payment_receipt();

-- Worker (service role): claims receipts younger than 2 days (older ones expire, no late bursts).
create function public.claim_payment_receipts(p_channels text[], p_limit integer default 25)
returns table (receipt_id uuid, channel text, customer_email text, customer_phone text, customer_name text, amount_cents bigint, paid_amount_cents bigint, label text, protocol text)
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.payment_receipts set status = 'expired' where status = 'pending' and created_at < now() - interval '2 days';
  update public.payment_receipts set status = 'failed', last_error_code = 'delivery_result_unknown' where status = 'sending' and created_at < now() - interval '1 hour';
  return query
  with claimed as (
    update public.payment_receipts r set status = 'sending'
    where r.id in (select id from public.payment_receipts where status = 'pending' and channel = any(p_channels) order by created_at limit least(greatest(coalesce(p_limit, 25), 1), 100) for update skip locked)
    returning r.id, r.channel, r.installment_id, r.agreement_installment_id, r.store_id
  )
  select c.id, c.channel, cu.email, cu.phone, cu.full_name,
    coalesce(i.amount_cents, ai.amount_cents), coalesce(i.paid_amount_cents, ai.paid_amount_cents),
    case when i.id is not null then 'parcela ' || i.installment_number || '/' || s.installment_count
         else case when ai.is_entry then 'entrada do acordo' else 'parcela ' || ai.number || ' do acordo' end end,
    a.protocol
  from claimed c
  left join public.installments i on i.id = c.installment_id
  left join public.agreement_installments ai on ai.id = c.agreement_installment_id
  left join public.agreements ag on ag.id = ai.agreement_id
  join public.sales s on s.id = coalesce(i.sale_id, ag.sale_id)
  join public.applications a on a.id = s.application_id
  join public.customers cu on cu.id = a.customer_id;
end; $$;

create function public.finish_payment_receipt(p_receipt_id uuid, p_success boolean, p_error_code text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.payment_receipts set status = case when p_success then 'sent' else 'failed' end, sent_at = case when p_success then now() end, last_error_code = left(p_error_code, 100)
  where id = p_receipt_id;
end; $$;
revoke all on function public.claim_payment_receipts(text[], integer), public.finish_payment_receipt(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_payment_receipts(text[], integer), public.finish_payment_receipt(uuid, boolean, text) to service_role;

-- 5 -------------------------------------------------------------------------------------------------
alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type in (
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message', 'store.payout_changed', 'document.flagged', 'collection.promise_broken', 'upload.received'
));
alter table public.collection_contacts add column broken_notified_at timestamptz;

create function public.notify_broken_promises()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_row record; v_count integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for v_row in
    select distinct on (c.sale_id) c.id, c.sale_id, c.store_id, c.promised_on, s.application_id
    from public.collection_contacts c join public.sales s on s.id = c.sale_id
    order by c.sale_id, c.created_at desc
  loop
    if v_row.promised_on is not null and v_row.promised_on < v_today
      and not exists (select 1 from public.collection_contacts where id = v_row.id and broken_notified_at is not null)
      and exists (select 1 from public.installments i where i.sale_id = v_row.sale_id and i.status not in ('paid', 'cancelled') and i.due_on < v_today) then
      perform private.notify_operators(v_row.store_id, 'collection.promise_broken', '/operador/solicitacoes/' || v_row.application_id, v_row.application_id, jsonb_build_object('promised_on', v_row.promised_on));
      update public.collection_contacts set broken_notified_at = now() where id = v_row.id;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end; $$;
revoke all on function public.notify_broken_promises() from public, anon, authenticated;
grant execute on function public.notify_broken_promises() to service_role;

-- 6 -------------------------------------------------------------------------------------------------
create table public.upload_sessions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  token_hash text not null unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes'
);
create table public.upload_session_files (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.upload_sessions(id) on delete cascade,
  store_id uuid not null,
  slot text not null check (slot in ('identity', 'address', 'bank_statement_1', 'bank_statement_2', 'bank_statement_3', 'payslip', 'other_income')),
  object_path text not null unique,
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 20971520),
  created_at timestamptz not null default now()
);
create index upload_session_files_session_idx on public.upload_session_files (session_id, created_at);
alter table public.upload_sessions enable row level security;
alter table public.upload_session_files enable row level security;
revoke all on public.upload_sessions, public.upload_session_files from anon, authenticated;
grant select on public.upload_sessions, public.upload_session_files to authenticated;
create policy upload_sessions_store_read on public.upload_sessions for select to authenticated using (store_id = (select private.current_store_id()));
create policy upload_session_files_store_read on public.upload_session_files for select to authenticated using (store_id = (select private.current_store_id()));

-- Store user opens a session for the phone; returns the raw token once (only its hash is kept).
create function public.create_upload_session()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_token text; v_id uuid;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if (select count(*) from public.upload_sessions where store_id = v_store and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many sessions' using errcode = '54000';
  end if;
  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.upload_sessions (store_id, token_hash, created_by) values (v_store, encode(extensions.digest(v_token, 'sha256'), 'hex'), (select auth.uid())) returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token);
end; $$;

-- Phone page (no login): session info by token.
create function public.upload_session_info(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_session public.upload_sessions;
begin
  if p_token is null or length(p_token) not between 40 and 60 then return null; end if;
  select * into v_session from public.upload_sessions where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and expires_at > now();
  if not found then return null; end if;
  return jsonb_build_object('session_id', v_session.id, 'store_id', v_session.store_id, 'expires_at', v_session.expires_at,
    'store_name', (select name from public.stores where id = v_session.store_id),
    'files', coalesce((select jsonb_agg(jsonb_build_object('slot', f.slot, 'created_at', f.created_at) order by f.created_at) from public.upload_session_files f where f.session_id = v_session.id), '[]'::jsonb));
end; $$;

-- Server (service role) registers a file the phone uploaded; the store is notified in real time.
create function public.register_upload_session_file(p_session_id uuid, p_slot text, p_object_path text, p_mime text, p_size bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_session public.upload_sessions;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_session from public.upload_sessions where id = p_session_id and expires_at > now();
  if not found then raise exception 'session expired' using errcode = '22023'; end if;
  if left(p_object_path, length(v_session.store_id::text || '/sessions/' || v_session.id::text || '/')) <> v_session.store_id::text || '/sessions/' || v_session.id::text || '/' then
    raise exception 'invalid path' using errcode = '42501';
  end if;
  if (select count(*) from public.upload_session_files where session_id = p_session_id) >= 20 then raise exception 'too many files' using errcode = '54000'; end if;
  insert into public.upload_session_files (session_id, store_id, slot, object_path, mime_type, file_size_bytes) values (p_session_id, v_session.store_id, p_slot, p_object_path, p_mime, p_size);
  if v_session.created_by is not null then
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
    values (v_session.created_by, v_session.store_id, 'upload.received', null, jsonb_build_object('slot', p_slot, 'session_id', p_session_id));
  end if;
end; $$;
revoke all on function public.create_upload_session() from public, anon;
grant execute on function public.create_upload_session() to authenticated;
revoke all on function public.upload_session_info(text) from public;
grant execute on function public.upload_session_info(text) to anon, authenticated;
revoke all on function public.register_upload_session_file(uuid, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.register_upload_session_file(uuid, text, text, text, bigint) to service_role;

-- 7 -------------------------------------------------------------------------------------------------
create table public.customer_verifications (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  store_id uuid not null,
  channel text not null check (channel in ('whatsapp', 'email')),
  destination_hint text not null check (length(destination_hint) <= 80),
  code_hash text not null,
  attempts smallint not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  verified_at timestamptz,
  constraint customer_verifications_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);
create index customer_verifications_application_idx on public.customer_verifications (application_id, created_at desc);
alter table public.customer_verifications enable row level security;
revoke all on public.customer_verifications from anon, authenticated;
grant select (id, application_id, store_id, channel, destination_hint, attempts, created_at, expires_at, verified_at) on public.customer_verifications to authenticated;
create policy customer_verifications_read on public.customer_verifications for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Server-only (service role): the code is generated and hashed on the server, never by the browser.
create function public.start_customer_verification(p_application_id uuid, p_channel text, p_hint text, p_code_hash text, p_user_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_app public.applications; v_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found or v_app.status not in ('approved', 'sale_completed') then raise exception 'application not approved' using errcode = '22023'; end if;
  if (select count(*) from public.customer_verifications where application_id = p_application_id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too many codes' using errcode = '54000';
  end if;
  insert into public.customer_verifications (application_id, store_id, channel, destination_hint, code_hash, created_by)
  values (p_application_id, v_app.store_id, p_channel, left(p_hint, 80), p_code_hash, p_user_id) returning id into v_id;
  return v_id;
end; $$;

create function public.confirm_customer_verification(p_application_id uuid, p_code_hash text, p_user_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_row public.customer_verifications;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_row from public.customer_verifications where application_id = p_application_id and verified_at is null order by created_at desc limit 1 for update;
  if not found then return 'no_code'; end if;
  if v_row.expires_at < now() then return 'expired'; end if;
  if v_row.attempts >= 5 then return 'locked'; end if;
  if v_row.code_hash <> p_code_hash then
    update public.customer_verifications set attempts = attempts + 1 where id = v_row.id;
    return 'wrong_code';
  end if;
  update public.customer_verifications set verified_at = now() where id = v_row.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_row.store_id, p_application_id, p_user_id, 'customer.verified', jsonb_build_object('channel', v_row.channel, 'hint', v_row.destination_hint));
  return 'verified';
end; $$;
revoke all on function public.start_customer_verification(uuid, text, text, text, uuid), public.confirm_customer_verification(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.start_customer_verification(uuid, text, text, text, uuid), public.confirm_customer_verification(uuid, text, uuid) to service_role;
