-- Operator "Hoje" module: assignment, categories, internal notes, inbox snooze, daily routine,
-- recurring and linked reminders, task comments, team counters and attachments in support and
-- customer replies. Writes go through operator-checked functions; reads follow RLS.

-- Customer requests: who is handling it.
alter table public.customer_requests add column assignee_id uuid references auth.users(id) on delete set null;
create index customer_requests_assignee_idx on public.customer_requests (assignee_id, status) where assignee_id is not null;

-- Support tickets: who handles it, what it is about and how urgent.
alter table public.support_tickets
  add column assignee_id uuid references auth.users(id) on delete set null,
  add column category text not null default 'outro' check (category in ('documentos', 'antecipacao', 'acesso', 'cobranca', 'contrato', 'outro')),
  add column priority text not null default 'normal' check (priority in ('normal', 'alta'));
create index support_tickets_assignee_idx on public.support_tickets (assignee_id, status) where assignee_id is not null;

create function private.assert_active_operator(p_user uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is not null and not exists (select 1 from public.user_memberships where user_id = p_user and role = 'operator' and active) then
    raise exception 'assignee must be an active operator' using errcode = '22023';
  end if;
end$$;
revoke all on function private.assert_active_operator(uuid) from public, anon, authenticated;

-- Assign or reclassify a customer request (operator only). p_kind null keeps the current kind.
create function public.operator_update_customer_request(p_id uuid, p_assignee uuid, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  perform private.assert_active_operator(p_assignee);
  if p_kind is not null and p_kind not in ('renegociacao', 'segunda_via', 'atualizar_dados', 'duvida', 'outro', 'mudar_vencimento', 'cancelamento', 'comprovante', 'golpe', 'nao_reconheco') then
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  update public.customer_requests set assignee_id = p_assignee, kind = coalesce(p_kind, kind) where id = p_id;
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
end$$;

-- Assign, categorise and prioritise a support ticket (operator only).
create function public.operator_update_support_ticket(p_id uuid, p_assignee uuid, p_category text, p_priority text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  perform private.assert_active_operator(p_assignee);
  if coalesce(p_category, '') not in ('documentos', 'antecipacao', 'acesso', 'cobranca', 'contrato', 'outro') or coalesce(p_priority, '') not in ('normal', 'alta') then
    raise exception 'invalid ticket fields' using errcode = '22023';
  end if;
  update public.support_tickets set assignee_id = p_assignee, category = p_category, priority = p_priority where id = p_id;
  if not found then raise exception 'ticket not found' using errcode = 'P0002'; end if;
end$$;

-- Reopen a closed ticket: the operator, or the store that owns it.
create function public.reopen_support_ticket(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  select store_id into v_store from public.support_tickets where id = p_id and status = 'closed';
  if v_store is null then raise exception 'ticket not found or not closed' using errcode = 'P0002'; end if;
  if not ((select private.is_operator()) or v_store = (select private.current_store_id())) then raise exception 'access denied' using errcode = '42501'; end if;
  update public.support_tickets set status = case when (select private.is_operator()) then 'answered' else 'open' end, closed_at = null, last_message_at = now() where id = p_id;
end$$;

-- Internal notes: only the team sees them.
create table public.operator_internal_notes (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('customer_request', 'support_ticket')),
  entity_id uuid not null,
  body text not null check (length(trim(body)) between 1 and 2000),
  author_id uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index operator_internal_notes_entity_idx on public.operator_internal_notes (entity, entity_id, created_at);
alter table public.operator_internal_notes enable row level security;
revoke all on public.operator_internal_notes from anon, authenticated;
grant select, insert on public.operator_internal_notes to authenticated;
create policy operator_internal_notes_read on public.operator_internal_notes for select to authenticated using ((select private.is_operator()));
create policy operator_internal_notes_insert on public.operator_internal_notes for insert to authenticated
  with check ((select private.is_operator()) and author_id = (select auth.uid()));

-- Inbox: hide an item until a moment (per operator). item_key is the inbox key, e.g. "t-<uuid>".
create table public.operator_inbox_snoozes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_key text not null check (item_key ~ '^[a-z]+-[0-9a-z_-]{1,120}$'),
  until timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (user_id, item_key)
);
alter table public.operator_inbox_snoozes enable row level security;
revoke all on public.operator_inbox_snoozes from anon, authenticated;
grant select, insert, update, delete on public.operator_inbox_snoozes to authenticated;
create policy operator_inbox_snoozes_own on public.operator_inbox_snoozes for all to authenticated
  using ((select private.is_operator()) and user_id = (select auth.uid()))
  with check ((select private.is_operator()) and user_id = (select auth.uid()) and until <= now() + interval '60 days');

-- Daily routine checks (per operator and day).
create table public.operator_routine_checks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  item text not null check (item in ('fila', 'antecipacoes', 'conciliacao', 'cobranca')),
  checked_at timestamptz not null default now(),
  primary key (user_id, day, item)
);
alter table public.operator_routine_checks enable row level security;
revoke all on public.operator_routine_checks from anon, authenticated;
grant select, insert, delete on public.operator_routine_checks to authenticated;
create policy operator_routine_checks_own on public.operator_routine_checks for all to authenticated
  using ((select private.is_operator()) and user_id = (select auth.uid()))
  with check ((select private.is_operator()) and user_id = (select auth.uid()));

-- Reminders: repeat and link to a store or customer (application and sale links already exist).
alter table public.operator_tasks
  add column repeat_rule text check (repeat_rule in ('daily', 'weekly', 'monthly')),
  add column store_id uuid references public.stores(id),
  add column customer_id uuid references public.customers(id);

-- Task comments: visible to whoever can see the task (the read policy on operator_tasks applies).
create table public.operator_task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.operator_tasks(id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users(id),
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index operator_task_comments_task_idx on public.operator_task_comments (task_id, created_at);
alter table public.operator_task_comments enable row level security;
revoke all on public.operator_task_comments from anon, authenticated;
grant select, insert on public.operator_task_comments to authenticated;
create policy operator_task_comments_read on public.operator_task_comments for select to authenticated
  using ((select private.is_operator()) and exists (select 1 from public.operator_tasks t where t.id = task_id));
create policy operator_task_comments_insert on public.operator_task_comments for insert to authenticated
  with check ((select private.is_operator()) and author_id = (select auth.uid()) and exists (select 1 from public.operator_tasks t where t.id = task_id));

-- Team counters for the queue: open tasks without a responsible person and open tasks per person.
create function public.operator_task_team_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'unassigned', (select count(*) from public.operator_tasks where done_at is null and assignee_id is null and created_by <> (select auth.uid())),
    'done_week', (select count(*) from public.operator_tasks where done_at >= now() - interval '7 days'),
    'by_person', coalesce((select jsonb_agg(row_to_json(r) order by r.open desc) from (
      select coalesce(t.assignee_id, t.created_by) user_id, coalesce(m.display_name, 'Operador') name, count(*) open,
             count(*) filter (where t.due_at < now()) overdue
      from public.operator_tasks t
      left join public.user_memberships m on m.user_id = coalesce(t.assignee_id, t.created_by) and m.role = 'operator'
      where t.done_at is null
      group by 1, 2
      limit 20) r), '[]'::jsonb));
end$$;
revoke all on function public.operator_task_team_counts() from public, anon;
grant execute on function public.operator_task_team_counts() to authenticated;

-- Due reminders notify their responsible person, also when they are not linked to a store
-- (personal reminders were skipped before).
create or replace function public.notify_due_tasks()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with due as (
    update public.operator_tasks set notified_at = now()
    where done_at is null and notified_at is null and due_at <= now()
    returning coalesce(assignee_id, created_by) user_id, title, application_id, sale_id, store_id
  ), inserted as (
    insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
    select d.user_id, coalesce(a.store_id, s.store_id, d.store_id), d.application_id, 'task.due',
           case when d.application_id is null and d.sale_id is null then '/operador/tarefas' else '/operador/pendencias' end,
           jsonb_build_object('title', left(d.title, 120))
    from due d left join public.applications a on a.id = d.application_id left join public.sales s on s.id = d.sale_id
    returning 1
  ) select count(*) into v_count from inserted;
  return v_count;
end$$;

-- Support attachments: files exchanged in a ticket, private bucket, read through the authorised route.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('support-attachments', 'support-attachments', false, 10485760, array['image/png', 'image/jpeg', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create table public.support_attachments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null,
  store_id uuid not null,
  from_operator boolean not null,
  uploaded_by uuid references auth.users(id) on delete set null,
  object_path text not null unique check (object_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|pdf)$'),
  file_name text not null check (length(file_name) between 1 and 120),
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'application/pdf')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 10485760),
  created_at timestamptz not null default now(),
  constraint support_attachments_ticket_same_store foreign key (ticket_id, store_id) references public.support_tickets(id, store_id) on delete cascade,
  constraint support_attachments_path_store check (left(object_path, 36) = store_id::text)
);
create index support_attachments_ticket_idx on public.support_attachments (ticket_id, created_at);
alter table public.support_attachments enable row level security;
revoke all on public.support_attachments from anon, authenticated;
grant select on public.support_attachments to authenticated;
create policy support_attachments_read on public.support_attachments for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Registers a file the server already stored. The caller must be an operator or the ticket's store.
create function public.register_support_attachment(p_ticket_id uuid, p_object_path text, p_file_name text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_operator boolean := (select private.is_operator()); v_id uuid;
begin
  select store_id into v_store from public.support_tickets where id = p_ticket_id and status <> 'closed';
  if v_store is null then raise exception 'ticket not found or closed' using errcode = 'P0002'; end if;
  if not (v_operator or v_store = (select private.current_store_id())) then raise exception 'access denied' using errcode = '42501'; end if;
  if (select count(*) from public.support_attachments where ticket_id = p_ticket_id) >= 20 then raise exception 'too many attachments' using errcode = '22023'; end if;
  insert into public.support_attachments (ticket_id, store_id, from_operator, uploaded_by, object_path, file_name, mime_type, file_size_bytes)
  values (p_ticket_id, v_store, v_operator, (select auth.uid()), p_object_path, left(trim(p_file_name), 120), p_mime, p_size)
  returning id into v_id;
  update public.support_tickets set last_message_at = now(), status = case when v_operator then 'answered' else 'open' end where id = p_ticket_id;
  return v_id;
end$$;
revoke all on function public.register_support_attachment(uuid, text, text, text, bigint) from public, anon;
grant execute on function public.register_support_attachment(uuid, text, text, text, bigint) to authenticated;

-- Operator files sent with a customer reply reuse the customer attachment storage and retention.
alter table public.customer_request_attachments
  add column uploaded_by_operator boolean not null default false,
  add column uploaded_by uuid references auth.users(id) on delete set null;
create function public.register_operator_request_attachment(p_request_id uuid, p_object_path text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_cpf text; v_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select cpf into v_cpf from public.customer_requests where id = p_request_id;
  if v_cpf is null then raise exception 'request not found' using errcode = 'P0002'; end if;
  if left(p_object_path, 12) <> v_cpf || '/' then raise exception 'invalid path' using errcode = '22023'; end if;
  if (select count(*) from public.customer_request_attachments where request_id = p_request_id) >= 10 then raise exception 'too many attachments' using errcode = '22023'; end if;
  insert into public.customer_request_attachments (request_id, cpf, object_path, mime_type, file_size_bytes, uploaded_by_operator, uploaded_by)
  values (p_request_id, v_cpf, p_object_path, p_mime, p_size, true, (select auth.uid()))
  returning id into v_id;
  return v_id;
end$$;

revoke all on function public.operator_update_customer_request(uuid, uuid, text), public.operator_update_support_ticket(uuid, uuid, text, text),
  public.reopen_support_ticket(uuid), public.register_operator_request_attachment(uuid, text, text, bigint) from public, anon;
grant execute on function public.operator_update_customer_request(uuid, uuid, text), public.operator_update_support_ticket(uuid, uuid, text, text),
  public.reopen_support_ticket(uuid), public.register_operator_request_attachment(uuid, text, text, bigint) to authenticated;

notify pgrst, 'reload schema';
