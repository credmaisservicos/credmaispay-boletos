-- Wave 2: customer notes/tags (store and operator), delivery data, team board, application transfer,
-- agreement proposals accepted by the customer, customer ratings and request feedback, customer
-- sessions and self export, contact opt-outs, queue pause, holidays, scheduled announcements,
-- pending contract reminders, public simulation rates and analyst statistics.

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message', 'store.payout_changed', 'document.flagged', 'collection.promise_broken', 'upload.received',
  'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided',
  'announcement.new', 'task.due', 'material.new', 'approval.expiring',
  'agreement.proposal_accepted', 'application.transferred', 'board.post', 'customer.rating'
]));

-- ---------------------------------------------------------------------------------------------
-- Store: notes, contact history, tags and favorites per customer.
create table public.store_customer_notes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  customer_id uuid not null references public.customers(id),
  kind text not null default 'nota' check (kind in ('nota', 'ligacao', 'whatsapp', 'visita', 'retorno')),
  body text not null check (length(trim(body)) between 1 and 1000),
  remind_on date,
  done boolean not null default false,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index store_customer_notes_idx on public.store_customer_notes (store_id, customer_id, created_at desc);
create table public.store_customer_tags (
  store_id uuid not null references public.stores(id),
  customer_id uuid not null references public.customers(id),
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  favorite boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (store_id, customer_id)
);
alter table public.store_customer_notes enable row level security;
alter table public.store_customer_tags enable row level security;
revoke all on public.store_customer_notes, public.store_customer_tags from anon, authenticated;
grant select, insert, update, delete on public.store_customer_notes, public.store_customer_tags to authenticated;
create policy store_customer_notes_all on public.store_customer_notes for all to authenticated
  using (store_id = (select private.current_store_id())) with check (store_id = (select private.current_store_id()) and created_by = (select auth.uid()));
create policy store_customer_tags_all on public.store_customer_tags for all to authenticated
  using (store_id = (select private.current_store_id())) with check (store_id = (select private.current_store_id()));

-- Operator: notes and tags per CPF (never visible to stores).
create table public.operator_customer_notes (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  body text not null check (length(trim(body)) between 1 and 2000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index operator_customer_notes_idx on public.operator_customer_notes (cpf, created_at desc);
create table public.operator_customer_tags (
  cpf text primary key check (cpf ~ '^[0-9]{11}$'),
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  updated_at timestamptz not null default now()
);
alter table public.operator_customer_notes enable row level security;
alter table public.operator_customer_tags enable row level security;
revoke all on public.operator_customer_notes, public.operator_customer_tags from anon, authenticated;
grant select, insert, update, delete on public.operator_customer_notes, public.operator_customer_tags to authenticated;
create policy operator_customer_notes_all on public.operator_customer_notes for all to authenticated
  using ((select private.is_operator())) with check ((select private.is_operator()) and created_by = (select auth.uid()));
create policy operator_customer_tags_all on public.operator_customer_tags for all to authenticated
  using ((select private.is_operator())) with check ((select private.is_operator()));

-- ---------------------------------------------------------------------------------------------
-- Store: delivery data of the product sold (serial, delivery date, warranty, checklist).
create table public.sale_deliveries (
  sale_id uuid primary key references public.sales(id),
  store_id uuid not null references public.stores(id),
  product_serial text check (product_serial is null or length(product_serial) <= 120),
  delivered_on date,
  scheduled_on date,
  warranty_months integer check (warranty_months is null or warranty_months between 0 and 120),
  checklist jsonb not null default '{}'::jsonb,
  notes text check (notes is null or length(notes) <= 1000),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.sale_deliveries enable row level security;
revoke all on public.sale_deliveries from anon, authenticated;
grant select, insert, update on public.sale_deliveries to authenticated;
create policy sale_deliveries_read on public.sale_deliveries for select to authenticated using ((select private.is_operator()) or store_id = (select private.current_store_id()));
create policy sale_deliveries_write on public.sale_deliveries for insert to authenticated
  with check (store_id = (select private.current_store_id()) and updated_by = (select auth.uid()) and exists (select 1 from public.sales s where s.id = sale_id and s.store_id = (select private.current_store_id())));
create policy sale_deliveries_update on public.sale_deliveries for update to authenticated
  using (store_id = (select private.current_store_id())) with check (store_id = (select private.current_store_id()) and updated_by = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Store: team board.
create table public.store_board_posts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  body text not null check (length(trim(body)) between 1 and 1000),
  pinned boolean not null default false,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index store_board_posts_idx on public.store_board_posts (store_id, created_at desc);
alter table public.store_board_posts enable row level security;
revoke all on public.store_board_posts from anon, authenticated;
grant select, insert, update, delete on public.store_board_posts to authenticated;
create policy store_board_read on public.store_board_posts for select to authenticated using (store_id = (select private.current_store_id()));
create policy store_board_insert on public.store_board_posts for insert to authenticated with check (store_id = (select private.current_store_id()) and created_by = (select auth.uid()));
create policy store_board_update on public.store_board_posts for update to authenticated using (store_id = (select private.current_store_id()) and (created_by = (select auth.uid()) or (select private.is_store_admin()))) with check (store_id = (select private.current_store_id()));
create policy store_board_delete on public.store_board_posts for delete to authenticated using (store_id = (select private.current_store_id()) and (created_by = (select auth.uid()) or (select private.is_store_admin())));

-- Store admin transfers an application to another seller (who becomes its owner).
create or replace function public.transfer_application(p_application_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_app public.applications;
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id and store_id = v_store for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.user_memberships m where m.user_id = p_user_id and m.store_id = v_store and m.active and m.role in ('store_admin', 'store_staff')) then
    raise exception 'invalid user' using errcode = '22023';
  end if;
  update public.applications set created_by = p_user_id, updated_at = now() where id = v_app.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_app.id, (select auth.uid()), 'application.transferred', jsonb_build_object('from', v_app.created_by, 'to', p_user_id));
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  values (p_user_id, v_store, v_app.id, 'application.transferred', '/loja/solicitacoes/' || v_app.id, jsonb_build_object('protocol', v_app.protocol));
end; $$;
revoke all on function public.transfer_application(uuid, uuid) from public, anon;
grant execute on function public.transfer_application(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Agreement proposals: the operator proposes, the customer accepts in the app, the operator creates
-- the agreement with the accepted terms (the database recomputes everything).
create table public.agreement_proposals (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id),
  store_id uuid not null references public.stores(id),
  installment_ids uuid[] not null check (cardinality(installment_ids) between 1 and 48),
  discount_bps integer not null check (discount_bps between 0 and 10000),
  entry_cents bigint not null check (entry_cents >= 0),
  installment_count integer not null check (installment_count between 1 and 48),
  first_due_on date not null,
  total_cents bigint not null check (total_cents > 0),
  part_cents bigint not null check (part_cents >= 0),
  note text check (note is null or length(note) <= 300),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'expired', 'done')),
  expires_at timestamptz not null default now() + interval '5 days',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create index agreement_proposals_sale_idx on public.agreement_proposals (sale_id, created_at desc);
alter table public.agreement_proposals enable row level security;
revoke all on public.agreement_proposals from anon, authenticated;
grant select on public.agreement_proposals to authenticated;
create policy agreement_proposals_read on public.agreement_proposals for select to authenticated using ((select private.is_operator()));

create or replace function public.create_agreement_proposal(p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint,
  p_installment_count integer, p_first_due_on date, p_total_cents bigint, p_part_cents bigint, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and status = 'active';
  if not found then raise exception 'sale not active' using errcode = '22023'; end if;
  update public.agreement_proposals set status = 'expired' where sale_id = p_sale_id and status = 'pending';
  insert into public.agreement_proposals (sale_id, store_id, installment_ids, discount_bps, entry_cents, installment_count, first_due_on, total_cents, part_cents, note, created_by)
  values (p_sale_id, v_sale.store_id, p_installment_ids, p_discount_bps, p_entry_cents, p_installment_count, p_first_due_on, p_total_cents, p_part_cents, nullif(trim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  return v_id;
end; $$;
revoke all on function public.create_agreement_proposal(uuid, uuid[], integer, bigint, integer, date, bigint, bigint, text) from public, anon;
grant execute on function public.create_agreement_proposal(uuid, uuid[], integer, bigint, integer, date, bigint, bigint, text) to authenticated;

create or replace function public.customer_agreement_proposals(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'sale_id', p.sale_id, 'protocol', a.protocol, 'product', a.sale_description,
      'entry_cents', p.entry_cents, 'installment_count', p.installment_count, 'part_cents', p.part_cents, 'total_cents', p.total_cents,
      'first_due_on', p.first_due_on, 'note', p.note, 'expires_at', p.expires_at) order by p.created_at desc)
    from public.agreement_proposals p join public.sales s on s.id = p.sale_id join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
    where c.cpf = v_cpf and p.status = 'pending' and p.expires_at > now()), '[]'::jsonb);
end; $$;
revoke all on function public.customer_agreement_proposals(text) from public;
grant execute on function public.customer_agreement_proposals(text) to anon, authenticated;

create or replace function public.customer_answer_agreement_proposal(p_token text, p_id uuid, p_accept boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_proposal public.agreement_proposals; v_app uuid; v_name text;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  select p.* into v_proposal from public.agreement_proposals p join public.sales s on s.id = p.sale_id join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where p.id = p_id and c.cpf = v_cpf for update of p;
  if not found then return 'not_found'; end if;
  if v_proposal.status <> 'pending' or v_proposal.expires_at <= now() then return 'expired'; end if;
  update public.agreement_proposals set status = case when p_accept then 'accepted' else 'rejected' end, answered_at = now() where id = p_id;
  select s.application_id, c.full_name into v_app, v_name from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = v_proposal.sale_id;
  if p_accept then
    perform private.notify_operators(v_proposal.store_id, 'agreement.proposal_accepted', '/operador/solicitacoes/' || v_app, v_app, jsonb_build_object('name', v_name));
  end if;
  return case when p_accept then 'accepted' else 'rejected' end;
end; $$;
revoke all on function public.customer_answer_agreement_proposal(text, uuid, boolean) from public;
grant execute on function public.customer_answer_agreement_proposal(text, uuid, boolean) to anon, authenticated;

-- Operator turns the accepted proposal into the agreement (the database recomputes the values).
create or replace function public.confirm_agreement_proposal(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_proposal public.agreement_proposals;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_proposal from public.agreement_proposals where id = p_id and status = 'accepted' for update;
  if not found then raise exception 'proposal not accepted' using errcode = '22023'; end if;
  perform public.create_agreement(v_proposal.sale_id, v_proposal.installment_ids, v_proposal.discount_bps, v_proposal.entry_cents,
    v_proposal.installment_count, greatest(v_proposal.first_due_on, (now() at time zone 'America/Sao_Paulo')::date), coalesce(v_proposal.note, 'Acordo aceito pelo cliente no app'));
  update public.agreement_proposals set status = 'done' where id = p_id;
end; $$;
revoke all on function public.confirm_agreement_proposal(uuid) from public, anon;
grant execute on function public.confirm_agreement_proposal(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Customer: ratings of store and service; feedback and reopening of requests.
create table public.customer_ratings (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  sale_id uuid not null references public.sales(id),
  store_id uuid not null references public.stores(id),
  store_stars smallint not null check (store_stars between 1 and 5),
  service_stars smallint not null check (service_stars between 1 and 5),
  comment text check (comment is null or length(comment) <= 1000),
  created_at timestamptz not null default now(),
  unique (cpf, sale_id)
);
alter table public.customer_ratings enable row level security;
revoke all on public.customer_ratings from anon, authenticated;
grant select on public.customer_ratings to authenticated;
create policy customer_ratings_read on public.customer_ratings for select to authenticated using ((select private.is_operator()) or store_id = (select private.current_store_id()));

create or replace function public.customer_rate_purchase(p_token text, p_sale_id uuid, p_store_stars integer, p_service_stars integer, p_comment text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_store uuid;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_store_stars not between 1 and 5 or p_service_stars not between 1 and 5 then return 'invalid'; end if;
  select s.store_id into v_store from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = p_sale_id and c.cpf = v_cpf;
  if v_store is null then return 'invalid'; end if;
  insert into public.customer_ratings (cpf, sale_id, store_id, store_stars, service_stars, comment)
  values (v_cpf, p_sale_id, v_store, p_store_stars, p_service_stars, nullif(left(trim(coalesce(p_comment, '')), 1000), ''))
  on conflict (cpf, sale_id) do update set store_stars = excluded.store_stars, service_stars = excluded.service_stars, comment = excluded.comment, created_at = now();
  perform private.notify_store(v_store, 'customer.rating', '/loja/avaliacoes', null, jsonb_build_object('stars', p_store_stars));
  return 'ok';
end; $$;
revoke all on function public.customer_rate_purchase(text, uuid, integer, integer, text) from public;
grant execute on function public.customer_rate_purchase(text, uuid, integer, integer, text) to anon, authenticated;

alter table public.customer_requests add column feedback smallint check (feedback is null or feedback between 1 and 5);
create or replace function public.customer_request_feedback(p_token text, p_id uuid, p_stars integer, p_reopen boolean, p_message text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_reopen then
    if length(trim(coalesce(p_message, ''))) < 3 then return 'invalid'; end if;
    update public.customer_requests set status = 'open', message = left(message || E'\n\n— Reaberto pelo cliente: ' || trim(p_message), 2000), response = response
    where id = p_id and cpf = v_cpf and status <> 'open';
  else
    if p_stars not between 1 and 5 then return 'invalid'; end if;
    update public.customer_requests set feedback = p_stars where id = p_id and cpf = v_cpf and status <> 'open';
  end if;
  return case when found then 'ok' else 'not_found' end;
end; $$;
revoke all on function public.customer_request_feedback(text, uuid, integer, boolean, text) from public;
grant execute on function public.customer_request_feedback(text, uuid, integer, boolean, text) to anon, authenticated;

-- Customer: connected devices, sign out others, and own data export (LGPD).
create or replace function public.customer_sessions_list(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_hash text := encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'user_agent', left(s.user_agent, 200), 'created_at', s.created_at, 'last_seen_at', s.last_seen_at, 'current', s.token_hash = v_hash) order by s.created_at desc)
    from public.customer_sessions s where s.cpf = v_cpf and s.revoked_at is null and s.expires_at > now()), '[]'::jsonb);
end; $$;
revoke all on function public.customer_sessions_list(text) from public;
grant execute on function public.customer_sessions_list(text) to anon, authenticated;

create or replace function public.customer_logout_others(p_token text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_hash text := encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex'); v_count integer;
begin
  if v_cpf is null then return 0; end if;
  update public.customer_sessions set revoked_at = now() where cpf = v_cpf and revoked_at is null and token_hash <> v_hash;
  get diagnostics v_count = row_count;
  return v_count;
end; $$;
revoke all on function public.customer_logout_others(text) from public;
grant execute on function public.customer_logout_others(text) to anon, authenticated;

create or replace function public.customer_self_export(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  insert into public.audit_events (event_type, details) values ('lgpd.self_export', jsonb_build_object('cpf_end', right(v_cpf, 4)));
  return jsonb_build_object('generated_at', now(), 'cpf', v_cpf,
    'cadastro', coalesce((select jsonb_agg(jsonb_build_object('nome', c.full_name, 'nascimento', c.birth_date, 'telefone', c.phone, 'email', c.email,
        'endereco', concat_ws(', ', c.address_line, c.address_number, c.address_complement, c.neighborhood, c.city, c.state, c.postal_code), 'profissao', c.occupation, 'renda_centavos', c.monthly_income_cents, 'loja', s.name))
      from public.customers c join public.stores s on s.id = c.store_id where c.cpf = v_cpf), '[]'::jsonb),
    'compras', (select public.customer_overview(p_token) -> 'purchases'),
    'pedidos', (select public.customer_overview(p_token) -> 'requests'),
    'avaliacoes', coalesce((select jsonb_agg(jsonb_build_object('loja', r.store_stars, 'atendimento', r.service_stars, 'comentario', r.comment, 'em', r.created_at)) from public.customer_ratings r where r.cpf = v_cpf), '[]'::jsonb));
end; $$;
revoke all on function public.customer_self_export(text) from public;
grant execute on function public.customer_self_export(text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Contact opt-outs ("não perturbe") respected by manual and bulk collection messages.
create table public.contact_optouts (
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  channel text not null check (channel in ('whatsapp', 'email', 'all')),
  reason text check (reason is null or length(reason) <= 300),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (cpf, channel)
);
alter table public.contact_optouts enable row level security;
revoke all on public.contact_optouts from anon, authenticated;
grant select, insert, delete on public.contact_optouts to authenticated;
create policy contact_optouts_all on public.contact_optouts for all to authenticated using ((select private.is_operator())) with check ((select private.is_operator()));

-- ---------------------------------------------------------------------------------------------
-- Queue pause with a message to the stores; holidays.
alter table public.platform_settings add column queue_paused_until timestamptz, add column queue_pause_message text check (queue_pause_message is null or length(queue_pause_message) <= 200);
grant select (queue_paused_until, queue_pause_message) on public.platform_settings to authenticated;
create or replace function public.set_queue_pause(p_minutes integer, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.platform_settings set queue_paused_until = case when coalesce(p_minutes, 0) > 0 then now() + make_interval(mins => least(p_minutes, 600)) end,
    queue_pause_message = case when coalesce(p_minutes, 0) > 0 then nullif(left(trim(coalesce(p_message, '')), 200), '') end where singleton;
end; $$;
revoke all on function public.set_queue_pause(integer, text) from public, anon;
grant execute on function public.set_queue_pause(integer, text) to authenticated;

create table public.holidays (
  day date primary key,
  name text not null check (length(trim(name)) between 2 and 80)
);
alter table public.holidays enable row level security;
revoke all on public.holidays from anon, authenticated;
grant select, insert, delete on public.holidays to authenticated;
create policy holidays_read on public.holidays for select to authenticated using (true);
create policy holidays_insert on public.holidays for insert to authenticated with check ((select private.operator_can('settings')));
create policy holidays_delete on public.holidays for delete to authenticated using ((select private.operator_can('settings')));
insert into public.holidays (day, name) values
  ('2026-11-02', 'Finados'), ('2026-11-15', 'Proclamação da República'), ('2026-11-20', 'Dia da Consciência Negra'), ('2026-12-25', 'Natal'),
  ('2027-01-01', 'Confraternização Universal'), ('2027-02-08', 'Carnaval'), ('2027-02-09', 'Carnaval'), ('2027-03-26', 'Sexta-feira Santa'),
  ('2027-04-21', 'Tiradentes'), ('2027-05-01', 'Dia do Trabalho'), ('2027-05-27', 'Corpus Christi'), ('2027-09-07', 'Independência'),
  ('2027-10-12', 'Nossa Senhora Aparecida'), ('2027-11-02', 'Finados'), ('2027-11-15', 'Proclamação da República'), ('2027-11-20', 'Dia da Consciência Negra'), ('2027-12-25', 'Natal')
on conflict (day) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Scheduled announcements: visible (and notified by the cron) from a date/time.
alter table public.store_announcements add column visible_from timestamptz not null default now(), add column notified_at timestamptz default now();
drop policy store_announcements_read on public.store_announcements;
create policy store_announcements_read on public.store_announcements for select to authenticated using (
  (select private.is_operator()) or (visible_from <= now() and private.announcement_targets_store(audience, segment, store_id, (select private.current_store_id())))
);
create or replace function public.create_scheduled_announcement(p_title text, p_body text, p_audience text, p_segment text, p_store_id uuid, p_visible_from timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_visible_from is null or p_visible_from <= now() then return public.create_announcement(p_title, p_body, p_audience, p_segment, p_store_id); end if;
  insert into public.store_announcements (title, body, audience, segment, store_id, created_by, visible_from, notified_at)
  values (trim(p_title), trim(p_body), p_audience, case when p_audience = 'segment' then p_segment end, case when p_audience = 'store' then p_store_id end, (select auth.uid()), p_visible_from, null)
  returning id into v_id;
  return v_id;
end; $$;
revoke all on function public.create_scheduled_announcement(text, text, text, text, uuid, timestamptz) from public, anon;
grant execute on function public.create_scheduled_announcement(text, text, text, text, uuid, timestamptz) to authenticated;

create or replace function public.notify_scheduled_announcements()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_row record; v_store record; v_count integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for v_row in select * from public.store_announcements where notified_at is null and visible_from <= now() for update loop
    for v_store in select s.id from public.stores s where s.active and private.announcement_targets_store(v_row.audience, v_row.segment, v_row.store_id, s.id) loop
      perform private.notify_store(v_store.id, 'announcement.new', '/loja/comunicados', null, jsonb_build_object('title', left(v_row.title, 120)));
    end loop;
    update public.store_announcements set notified_at = now() where id = v_row.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $$;
revoke all on function public.notify_scheduled_announcements() from public, anon, authenticated;
grant execute on function public.notify_scheduled_announcements() to service_role;

-- ---------------------------------------------------------------------------------------------
-- Pending contract reminders (the cron sends the message; this table limits to 3, every 2 days).
create table public.contract_reminders (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id),
  sent_at timestamptz not null default now()
);
create index contract_reminders_sale_idx on public.contract_reminders (sale_id, sent_at desc);
alter table public.contract_reminders enable row level security;
revoke all on public.contract_reminders from anon, authenticated;

create or replace function public.claim_contract_reminders(p_limit integer)
returns table (sale_id uuid, name text, phone text, email text, store_name text, protocol text, cpf text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
  with due as (
    select k.sale_id from public.sale_contracts k join public.sales s on s.id = k.sale_id
    where k.status = 'pending' and s.status = 'active' and k.created_at < now() - interval '1 day'
      and (select count(*) from public.contract_reminders r where r.sale_id = k.sale_id) < 3
      and not exists (select 1 from public.contract_reminders r where r.sale_id = k.sale_id and r.sent_at > now() - interval '2 days')
    limit least(coalesce(p_limit, 50), 200)
  ), marked as (
    insert into public.contract_reminders (sale_id) select due.sale_id from due returning contract_reminders.sale_id
  )
  select m.sale_id, c.full_name, c.phone, c.email, st.name, a.protocol, c.cpf
  from marked m join public.sales s on s.id = m.sale_id join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id;
end; $$;
revoke all on function public.claim_contract_reminders(integer) from public, anon, authenticated;
grant execute on function public.claim_contract_reminders(integer) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Public simulation rates (for the public simulator and the customer app).
create or replace function public.public_simulation_rates()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('monthly_bps', default_addon_rate_bps, 'weekly_bps', default_weekly_rate_bps, 'fortnightly_bps', default_fortnightly_rate_bps)
  from public.platform_settings where singleton
$$;
revoke all on function public.public_simulation_rates() from public;
grant execute on function public.public_simulation_rates() to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Analyst statistics and most common refusal reasons.
create or replace function public.analyst_stats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_today timestamptz := ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo';
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'today', (select count(*) from public.application_decisions where operator_id = v_uid and created_at >= v_today),
    'week', (select count(*) from public.application_decisions where operator_id = v_uid and created_at >= now() - interval '7 days'),
    'avg_minutes_week', (select round(avg(extract(epoch from (d.created_at - a.submitted_at)) / 60)) from public.application_decisions d join public.applications a on a.id = d.application_id
      where d.operator_id = v_uid and d.created_at >= now() - interval '7 days' and d.created_at >= a.submitted_at),
    'refusal_reasons', coalesce((select jsonb_agg(x) from (select jsonb_build_object('reason', left(trim(reason), 80), 'count', count(*)) as x
      from public.application_decisions where action = 'rejected' and created_at >= now() - interval '90 days' and reason is not null
      group by left(trim(reason), 80) order by count(*) desc limit 8) q), '[]'::jsonb)
  );
end; $$;
revoke all on function public.analyst_stats() from public, anon;
grant execute on function public.analyst_stats() to authenticated;
