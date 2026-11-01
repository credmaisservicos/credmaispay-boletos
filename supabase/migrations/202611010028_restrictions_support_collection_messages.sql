-- Four operational modules that do not depend on the bank API:
-- 1. Internal CPF restriction list, set by hand by credit operators. It only shows a warning in the
--    analysis (credit decision stays human; nothing is blocked automatically). Stores never see it.
-- 2. Support tickets between a store and CredMaisPay, optionally linked to an application.
-- 3. Collection contact history (manual collection queue): calls, messages, promises to pay.
-- 4. Editable e-mail and WhatsApp templates for the customer reminders.

-- 1. CPF restrictions ---------------------------------------------------------------------------
create table public.cpf_restrictions (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^\d{11}$'),
  reason text not null check (length(trim(reason)) between 5 and 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references auth.users(id) on delete set null,
  removed_reason text check (removed_reason is null or length(trim(removed_reason)) between 5 and 500)
);
create unique index cpf_restrictions_active_cpf on public.cpf_restrictions (cpf) where removed_at is null;
alter table public.cpf_restrictions enable row level security;
revoke all on public.cpf_restrictions from anon, authenticated;
grant select on public.cpf_restrictions to authenticated;
create policy cpf_restrictions_operator_read on public.cpf_restrictions for select to authenticated
  using ((select private.is_operator()));

create function public.add_cpf_restriction(p_cpf text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_id uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_cpf !~ '^\d{11}$' then raise exception 'invalid cpf' using errcode = '22023'; end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'reason required' using errcode = '22023'; end if;
  if exists (select 1 from public.cpf_restrictions where cpf = v_cpf and removed_at is null) then
    raise exception 'cpf already restricted' using errcode = '23505';
  end if;
  insert into public.cpf_restrictions (cpf, reason, created_by) values (v_cpf, trim(p_reason), (select auth.uid())) returning id into v_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'restriction.added', jsonb_build_object('restriction_id', v_id, 'cpf_end', right(v_cpf, 4)));
  return v_id;
end;
$$;

create function public.remove_cpf_restriction(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'reason required' using errcode = '22023'; end if;
  update public.cpf_restrictions set removed_at = now(), removed_by = (select auth.uid()), removed_reason = trim(p_reason)
  where id = p_id and removed_at is null;
  if not found then raise exception 'restriction not found' using errcode = '22023'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'restriction.removed', jsonb_build_object('restriction_id', p_id));
end;
$$;
revoke all on function public.add_cpf_restriction(text, text) from public, anon;
revoke all on function public.remove_cpf_restriction(uuid, text) from public, anon;
grant execute on function public.add_cpf_restriction(text, text) to authenticated;
grant execute on function public.remove_cpf_restriction(uuid, text) to authenticated;

-- 2. Support tickets ----------------------------------------------------------------------------
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  application_id uuid,
  subject text not null check (length(trim(subject)) between 3 and 140),
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  opened_by_operator boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint support_tickets_id_store unique (id, store_id),
  constraint support_tickets_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);
create index support_tickets_store_idx on public.support_tickets (store_id, last_message_at desc);
create index support_tickets_status_idx on public.support_tickets (status, last_message_at desc);

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null,
  store_id uuid not null,
  author_id uuid references auth.users(id) on delete set null,
  from_operator boolean not null,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  constraint support_messages_ticket_same_store foreign key (ticket_id, store_id) references public.support_tickets(id, store_id) on delete cascade
);
create index support_messages_ticket_idx on public.support_messages (ticket_id, created_at);

alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
revoke all on public.support_tickets, public.support_messages from anon, authenticated;
grant select on public.support_tickets, public.support_messages to authenticated;
create policy support_tickets_read on public.support_tickets for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));
create policy support_messages_read on public.support_messages for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type in (
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message'
));

-- Store members open tickets for their store; operators open them for a given store (or the store of
-- the linked application). The first message is the description.
create function public.open_support_ticket(p_subject text, p_body text, p_application_id uuid default null, p_store_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operator boolean := (select private.is_operator());
  v_store uuid;
  v_ticket uuid;
begin
  if v_operator then
    v_store := coalesce(p_store_id, (select store_id from public.applications where id = p_application_id));
    if v_store is null or not exists (select 1 from public.stores where id = v_store) then raise exception 'store required' using errcode = '22023'; end if;
  else
    v_store := (select private.current_store_id());
    if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
    if p_store_id is not null and p_store_id <> v_store then raise exception 'store access required' using errcode = '42501'; end if;
  end if;
  if p_application_id is not null and not exists (select 1 from public.applications where id = p_application_id and store_id = v_store) then
    raise exception 'application not found' using errcode = '22023';
  end if;
  if p_subject is null or length(trim(p_subject)) not between 3 and 140 then raise exception 'invalid subject' using errcode = '22023'; end if;
  if p_body is null or length(trim(p_body)) not between 1 and 4000 then raise exception 'invalid message' using errcode = '22023'; end if;
  if (select count(*) from public.support_tickets where store_id = v_store and status <> 'closed') >= 30 then
    raise exception 'too many open tickets' using errcode = '54000';
  end if;
  insert into public.support_tickets (store_id, application_id, subject, status, opened_by_operator, created_by)
  values (v_store, p_application_id, trim(p_subject), case when v_operator then 'answered' else 'open' end, v_operator, (select auth.uid()))
  returning id into v_ticket;
  insert into public.support_messages (ticket_id, store_id, author_id, from_operator, body)
  values (v_ticket, v_store, (select auth.uid()), v_operator, trim(p_body));
  if v_operator then
    perform private.notify_store(v_store, 'support.message', '/loja/suporte/' || v_ticket, p_application_id, jsonb_build_object('subject', trim(p_subject), 'opened', true));
  else
    perform private.notify_operators(v_store, 'support.message', '/operador/suporte/' || v_ticket, p_application_id, jsonb_build_object('subject', trim(p_subject), 'opened', true));
  end if;
  return v_ticket;
end;
$$;

-- Reply from either side (a reply reopens a closed ticket). Status shows who must act next.
create function public.reply_support_ticket(p_ticket_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operator boolean := (select private.is_operator());
  v_ticket public.support_tickets;
begin
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found or (not v_operator and v_ticket.store_id is distinct from (select private.current_store_id())) then
    raise exception 'ticket not found' using errcode = '42501';
  end if;
  if p_body is null or length(trim(p_body)) not between 1 and 4000 then raise exception 'invalid message' using errcode = '22023'; end if;
  insert into public.support_messages (ticket_id, store_id, author_id, from_operator, body)
  values (v_ticket.id, v_ticket.store_id, (select auth.uid()), v_operator, trim(p_body));
  update public.support_tickets set status = case when v_operator then 'answered' else 'open' end, last_message_at = now(), closed_at = null
  where id = v_ticket.id;
  if v_operator then
    perform private.notify_store(v_ticket.store_id, 'support.message', '/loja/suporte/' || v_ticket.id, v_ticket.application_id, jsonb_build_object('subject', v_ticket.subject));
  else
    perform private.notify_operators(v_ticket.store_id, 'support.message', '/operador/suporte/' || v_ticket.id, v_ticket.application_id, jsonb_build_object('subject', v_ticket.subject));
  end if;
end;
$$;

create function public.close_support_ticket(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operator boolean := (select private.is_operator());
begin
  update public.support_tickets set status = 'closed', closed_at = now()
  where id = p_ticket_id and status <> 'closed'
    and (v_operator or store_id = (select private.current_store_id()));
  if not found then raise exception 'ticket not found' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.open_support_ticket(text, text, uuid, uuid) from public, anon;
revoke all on function public.reply_support_ticket(uuid, text) from public, anon;
revoke all on function public.close_support_ticket(uuid) from public, anon;
grant execute on function public.open_support_ticket(text, text, uuid, uuid) to authenticated;
grant execute on function public.reply_support_ticket(uuid, text) to authenticated;
grant execute on function public.close_support_ticket(uuid) to authenticated;

-- 3. Collection contacts ------------------------------------------------------------------------
create table public.collection_contacts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  sale_id uuid not null,
  installment_id uuid references public.installments(id),
  channel text not null check (channel in ('phone', 'whatsapp', 'email', 'sms', 'in_person', 'other')),
  outcome text not null check (outcome in ('no_answer', 'promised', 'refused', 'wrong_contact', 'paid_reported', 'callback', 'other')),
  promised_on date,
  note text check (note is null or length(note) <= 1000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint collection_contacts_sale_same_store foreign key (sale_id, store_id) references public.sales(id, store_id),
  constraint collection_contacts_promise check ((outcome in ('promised', 'callback')) = (promised_on is not null))
);
create index collection_contacts_sale_idx on public.collection_contacts (sale_id, created_at desc);
alter table public.collection_contacts enable row level security;
revoke all on public.collection_contacts from anon, authenticated;
grant select on public.collection_contacts to authenticated;
create policy collection_contacts_operator_read on public.collection_contacts for select to authenticated
  using ((select private.is_operator()));

create function public.record_collection_contact(p_sale_id uuid, p_installment_id uuid, p_channel text, p_outcome text, p_promised_on date, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then raise exception 'sale not found' using errcode = '22023'; end if;
  if p_installment_id is not null and not exists (select 1 from public.installments where id = p_installment_id and sale_id = p_sale_id) then
    raise exception 'installment not found' using errcode = '22023';
  end if;
  if p_outcome in ('promised', 'callback') then
    if p_promised_on is null or p_promised_on < v_today or p_promised_on > v_today + 60 then raise exception 'invalid date' using errcode = '22023'; end if;
  elsif p_promised_on is not null then
    raise exception 'date only for promises' using errcode = '22023';
  end if;
  insert into public.collection_contacts (store_id, sale_id, installment_id, channel, outcome, promised_on, note, created_by)
  values (v_sale.store_id, v_sale.id, p_installment_id, p_channel, p_outcome, p_promised_on, nullif(trim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'collection.contact',
    jsonb_build_object('contact_id', v_id, 'channel', p_channel, 'outcome', p_outcome, 'promised_on', p_promised_on));
  return v_id;
end;
$$;
revoke all on function public.record_collection_contact(uuid, uuid, text, text, date, text) from public, anon;
grant execute on function public.record_collection_contact(uuid, uuid, text, text, date, text) to authenticated;

-- 4. Message templates --------------------------------------------------------------------------
create table public.message_templates (
  key text primary key check (key in ('email_reminder', 'email_overdue', 'whatsapp_reminder', 'whatsapp_overdue')),
  subject text check (subject is null or length(subject) between 3 and 200),
  body text not null check (length(body) between 20 and 4000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.message_templates enable row level security;
revoke all on public.message_templates from anon, authenticated;
grant select on public.message_templates to authenticated;
create policy message_templates_operator_read on public.message_templates for select to authenticated
  using ((select private.is_operator()));

-- p_body null restores the default text (the row is removed).
create function public.save_message_template(p_key text, p_subject text, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_key not in ('email_reminder', 'email_overdue', 'whatsapp_reminder', 'whatsapp_overdue') then raise exception 'invalid key' using errcode = '22023'; end if;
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
end;
$$;
revoke all on function public.save_message_template(text, text, text) from public, anon;
grant execute on function public.save_message_template(text, text, text) to authenticated;
