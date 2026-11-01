-- Customer app (/cliente): login by CPF with a one-time code sent to the customer's phone/e-mail,
-- 30-day sessions (only token hashes stored), overview of every purchase of that CPF in all stores,
-- contract acceptance inside the app, and service requests answered by the operators.

create table public.customer_login_codes (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^\d{11}$'),
  code_hash text not null,
  attempts smallint not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz
);
create index customer_login_codes_cpf_idx on public.customer_login_codes (cpf, created_at desc);

create table public.customer_sessions (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^\d{11}$'),
  token_hash text not null unique,
  user_agent text check (length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked_at timestamptz
);
create index customer_sessions_cpf_idx on public.customer_sessions (cpf);

create table public.customer_requests (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^\d{11}$'),
  customer_name text not null,
  store_id uuid references public.stores(id),
  sale_id uuid references public.sales(id),
  kind text not null check (kind in ('renegociacao', 'segunda_via', 'atualizar_dados', 'duvida', 'outro')),
  message text not null check (length(trim(message)) between 3 and 2000),
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  response text check (response is null or length(response) <= 2000),
  responded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  responded_at timestamptz
);
create index customer_requests_status_idx on public.customer_requests (status, created_at desc);

alter table public.customer_login_codes enable row level security;
alter table public.customer_sessions enable row level security;
alter table public.customer_requests enable row level security;
revoke all on public.customer_login_codes, public.customer_sessions, public.customer_requests from anon, authenticated;
grant select on public.customer_requests to authenticated;
create policy customer_requests_operator_read on public.customer_requests for select to authenticated using ((select private.is_operator()));

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type in (
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message', 'store.payout_changed', 'document.flagged', 'collection.promise_broken', 'upload.received',
  'sale.completed', 'contract.accepted', 'customer.request'
));

-- Session lookup (null when the token is unknown, expired or revoked); refreshes last_seen_at.
create function private.customer_session_cpf(p_token text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  update public.customer_sessions set last_seen_at = now()
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now()
  returning cpf into v_cpf;
  return v_cpf;
end; $$;
revoke all on function private.customer_session_cpf(text) from public;

-- Contacts to send the code to (service role only: the server sends; nothing is shown to the browser).
create function public.customer_login_contacts(p_cpf text)
returns table (name text, phone text, email text)
language sql stable security definer set search_path = '' as $$
  select distinct on (c.phone, c.email) c.full_name, c.phone, c.email
  from public.customers c
  where c.cpf = regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g')
    and exists (select 1 from public.applications a join public.sales s on s.application_id = a.id where a.customer_id = c.id)
  order by c.phone, c.email
$$;

create function public.start_customer_login(p_cpf text, p_code_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf !~ '^\d{11}$' then return 'invalid'; end if;
  if (select count(*) from public.customer_login_codes where cpf = v_cpf and created_at > now() - interval '1 hour') >= 5 then return 'too_many'; end if;
  insert into public.customer_login_codes (cpf, code_hash) values (v_cpf, p_code_hash);
  return 'ok';
end; $$;

create function public.verify_customer_login(p_cpf text, p_code_hash text, p_token_hash text, p_user_agent text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'); v_code public.customer_login_codes;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_code from public.customer_login_codes where cpf = v_cpf and used_at is null order by created_at desc limit 1 for update;
  if not found or v_code.expires_at < now() then return 'expired'; end if;
  if v_code.attempts >= 5 then return 'locked'; end if;
  if v_code.code_hash <> p_code_hash then
    update public.customer_login_codes set attempts = attempts + 1 where id = v_code.id;
    return 'wrong_code';
  end if;
  update public.customer_login_codes set used_at = now() where id = v_code.id;
  insert into public.customer_sessions (cpf, token_hash, user_agent) values (v_cpf, p_token_hash, left(p_user_agent, 300));
  return 'ok';
end; $$;

create function public.customer_logout(p_token text)
returns void language sql security definer set search_path = '' as $$
  update public.customer_sessions set revoked_at = now() where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and revoked_at is null
$$;

-- Everything the customer sees: purchases of this CPF in every store, with installments,
-- agreement installments, contract status and the amounts updated to today.
create function public.customer_overview(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_result jsonb;
begin
  if v_cpf is null then return null; end if;
  select jsonb_build_object(
    'cpf', v_cpf,
    'name', (select c.full_name from public.customers c where c.cpf = v_cpf order by c.updated_at desc limit 1),
    'today', v_today,
    'support', (select jsonb_build_object('phone', nullif(support_phone, ''), 'email', nullif(support_email, ''), 'legal_name', nullif(beneficiary_legal_name, '')) from public.platform_settings where singleton),
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sale_id', s.id, 'protocol', a.protocol, 'product', coalesce(nullif(a.sale_description, ''), 'Compra no crediário'),
        'store', st.name, 'store_phone', st.phone, 'created_at', s.created_at, 'status', s.status,
        'sale_amount_cents', s.sale_amount_cents, 'entry_cents', s.entry_cents, 'entry_status', s.entry_status, 'entry_pix', case when s.entry_status = 'pending' and s.entry_charge_expires_at > now() then s.entry_pix_copy_paste end,
        'installment_count', s.installment_count, 'frequency', s.payment_frequency, 'total_installments_cents', s.total_installments_cents,
        'contract', (select jsonb_build_object('status', sc.status, 'accepted_at', sc.accepted_at, 'sha256', sc.body_sha256, 'body', sc.body) from public.sale_contracts sc where sc.sale_id = s.id and sc.status <> 'cancelled'),
        'installments', coalesce((select jsonb_agg(jsonb_build_object(
          'number', i.installment_number, 'due_on', i.due_on, 'amount_cents', i.amount_cents, 'status', i.status, 'paid_at', i.paid_at,
          'paid_amount_cents', i.paid_amount_cents, 'renegotiated', i.agreement_id is not null,
          'boleto_url', case when i.status not in ('paid', 'cancelled') then i.boleto_url end, 'digitable_line', case when i.status not in ('paid', 'cancelled') then i.digitable_line end,
          'updated_cents', case when i.status not in ('paid', 'cancelled') and i.due_on < v_today then i.amount_cents + private.late_charges_cents(i.amount_cents, i.due_on, v_today) end
        ) order by i.installment_number) from public.installments i where i.sale_id = s.id), '[]'::jsonb),
        'agreement', (select jsonb_build_object('total_cents', ag.total_cents, 'status', ag.status, 'installments', coalesce((select jsonb_agg(jsonb_build_object(
            'number', ai.number, 'is_entry', ai.is_entry, 'due_on', ai.due_on, 'amount_cents', ai.amount_cents, 'status', ai.status, 'paid_at', ai.paid_at,
            'boleto_url', case when ai.status = 'open' then ai.boleto_url end, 'digitable_line', case when ai.status = 'open' then ai.digitable_line end
          ) order by ai.number) from public.agreement_installments ai where ai.agreement_id = ag.id), '[]'::jsonb))
          from public.agreements ag where ag.sale_id = s.id and ag.status <> 'cancelled' order by ag.created_at desc limit 1)
      ) order by s.created_at desc)
      from public.customers c
      join public.applications a on a.customer_id = c.id
      join public.sales s on s.application_id = a.id
      join public.stores st on st.id = s.store_id
      where c.cpf = v_cpf), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'message', r.message, 'status', r.status, 'response', r.response, 'created_at', r.created_at, 'responded_at', r.responded_at, 'protocol', (select a.protocol from public.sales s join public.applications a on a.id = s.application_id where s.id = r.sale_id)) order by r.created_at desc) from public.customer_requests r where r.cpf = v_cpf), '[]'::jsonb)
  ) into v_result;
  return v_result;
end; $$;

-- The customer's contract for one purchase (PDF download), by session.
create function public.customer_contract(p_token text, p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_contract public.sale_contracts;
begin
  if v_cpf is null then return null; end if;
  select sc.* into v_contract from public.sale_contracts sc join public.sales s on s.id = sc.sale_id join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where sc.sale_id = p_sale_id and c.cpf = v_cpf and sc.status <> 'cancelled';
  if not found then return null; end if;
  return jsonb_build_object('body', v_contract.body, 'sha256', v_contract.body_sha256, 'version', v_contract.template_version, 'status', v_contract.status, 'accepted_at', v_contract.accepted_at, 'accepted_name', v_contract.accepted_name);
end; $$;

-- Acceptance inside the app (server role; the server forwards the customer's IP and browser).
create function public.customer_accept_contract(p_token text, p_sale_id uuid, p_full_name text, p_sha256 text, p_ip text, p_user_agent text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text; v_contract public.sale_contracts; v_name text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  v_cpf := private.customer_session_cpf(p_token);
  if v_cpf is null then return 'invalid_session'; end if;
  select sc.* into v_contract from public.sale_contracts sc join public.sales s on s.id = sc.sale_id join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where sc.sale_id = p_sale_id and c.cpf = v_cpf for update of sc;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_name from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = p_sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_name), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = now(), accepted_name = left(trim(p_full_name), 180), accepted_ip = left(trim(coalesce(p_ip, '')), 100), accepted_user_agent = left(p_user_agent, 400), accepted_sha256 = v_contract.body_sha256
  where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  select v_contract.store_id, s.application_id, null, 'contract.accepted', jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version, 'sha256', v_contract.body_sha256, 'channel', 'app')
  from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end; $$;

-- Service request from the customer (renegotiation, second copy, data update, question).
create function public.customer_create_request(p_token text, p_kind text, p_sale_id uuid, p_message text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_store uuid; v_name text; v_id uuid;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_kind not in ('renegociacao', 'segunda_via', 'atualizar_dados', 'duvida', 'outro') or p_message is null or length(trim(p_message)) not between 3 and 2000 then return 'invalid'; end if;
  if (select count(*) from public.customer_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 10 then return 'too_many'; end if;
  if p_sale_id is not null then
    select s.store_id into v_store from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = p_sale_id and c.cpf = v_cpf;
    if v_store is null then return 'invalid'; end if;
  end if;
  select full_name into v_name from public.customers where cpf = v_cpf order by updated_at desc limit 1;
  insert into public.customer_requests (cpf, customer_name, store_id, sale_id, kind, message) values (v_cpf, v_name, v_store, p_sale_id, p_kind, trim(p_message)) returning id into v_id;
  insert into public.user_notifications (user_id, store_id, event_type, href, details)
  select m.user_id, coalesce(v_store, (select store_id from public.customers where cpf = v_cpf order by updated_at desc limit 1)), 'customer.request', '/operador/atendimentos', jsonb_build_object('kind', p_kind, 'name', v_name)
  from public.user_memberships m where m.role = 'operator' and m.active;
  return 'ok';
end; $$;

-- Operator answers (any operator); the server then sends the answer to the customer.
create function public.answer_customer_request(p_id uuid, p_response text, p_close boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_request public.customer_requests;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_response is null or length(trim(p_response)) not between 2 and 2000 then raise exception 'invalid response' using errcode = '22023'; end if;
  update public.customer_requests set response = trim(p_response), status = case when p_close then 'closed' else 'answered' end, responded_by = (select auth.uid()), responded_at = now()
  where id = p_id returning * into v_request;
  if not found then raise exception 'request not found' using errcode = '22023'; end if;
  return jsonb_build_object('cpf', v_request.cpf, 'name', v_request.customer_name,
    'phone', (select phone from public.customers where cpf = v_request.cpf order by updated_at desc limit 1),
    'email', (select email from public.customers where cpf = v_request.cpf order by updated_at desc limit 1));
end; $$;

revoke all on function public.customer_login_contacts(text), public.start_customer_login(text, text), public.verify_customer_login(text, text, text, text), public.customer_accept_contract(text, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.customer_login_contacts(text), public.start_customer_login(text, text), public.verify_customer_login(text, text, text, text), public.customer_accept_contract(text, uuid, text, text, text, text) to service_role;
revoke all on function public.customer_logout(text), public.customer_overview(text), public.customer_contract(text, uuid), public.customer_create_request(text, text, uuid, text) from public;
grant execute on function public.customer_logout(text), public.customer_overview(text), public.customer_contract(text, uuid), public.customer_create_request(text, text, uuid, text) to anon, authenticated;
revoke all on function public.answer_customer_request(uuid, text, boolean) from public, anon;
grant execute on function public.answer_customer_request(uuid, text, boolean) to authenticated;
