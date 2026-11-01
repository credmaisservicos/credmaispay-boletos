-- Credit contract with digital acceptance by the customer.
-- * Versioned templates edited by admins (placeholders are filled from the sale).
-- * A contract is generated for each new sale with the exact text and its SHA-256.
-- * The customer accepts in the portal: checkbox + full name typed. The database records the time,
--   the IP and user agent read from the request headers (not sent by the browser), and the hash of
--   the accepted text. Accepted contracts never change.

create table public.contract_templates (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique check (version >= 1),
  body text not null check (length(body) between 50 and 50000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.contract_templates enable row level security;
revoke all on public.contract_templates from anon, authenticated;
grant select on public.contract_templates to authenticated;
create policy contract_templates_operator_read on public.contract_templates for select to authenticated using ((select private.is_operator()));

create table public.sale_contracts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null unique,
  template_version integer not null,
  body text not null,
  body_sha256 text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'cancelled')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_name text check (length(accepted_name) <= 180),
  accepted_ip text check (length(accepted_ip) <= 100),
  accepted_user_agent text check (length(accepted_user_agent) <= 400),
  accepted_sha256 text,
  constraint sale_contracts_sale_same_store foreign key (sale_id, store_id) references public.sales(id, store_id)
);
alter table public.sale_contracts enable row level security;
revoke all on public.sale_contracts from anon, authenticated;
grant select on public.sale_contracts to authenticated;
create policy sale_contracts_read on public.sale_contracts for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Accepted contracts are immutable (even for the service role only the cancel of a pending one is allowed).
create function private.protect_accepted_contract()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'accepted' then raise exception 'accepted contracts cannot change' using errcode = '55000'; end if;
  return new;
end;
$$;
create trigger sale_contracts_immutable before update or delete on public.sale_contracts
  for each row execute function private.protect_accepted_contract();
revoke all on function private.protect_accepted_contract() from public;

create function public.save_contract_template(p_body text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_body is null or length(trim(p_body)) not between 50 and 50000 then raise exception 'invalid template' using errcode = '22023'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.contract_templates;
  insert into public.contract_templates (version, body, created_by) values (v_version, trim(p_body), (select auth.uid()));
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'contract.template_saved', jsonb_build_object('version', v_version));
  return v_version;
end;
$$;

-- Fills the placeholders of the latest template with the sale data.
create function private.render_contract(p_sale_id uuid)
returns table (version integer, body text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_template public.contract_templates;
  v_sale public.sales;
  v_text text;
  v_money text := 'FM999G999G990D00';
  v_dues text;
begin
  select * into v_template from public.contract_templates order by version desc limit 1;
  if not found then return; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  select string_agg(i.installment_number || 'ª: ' || to_char(i.due_on, 'DD/MM/YYYY') || ' - R$ ' || trim(to_char(i.amount_cents / 100.0, v_money)), '; ' order by i.installment_number)
    into v_dues from public.installments i where i.sale_id = v_sale.id;
  select replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    v_template.body,
    '{{cliente}}', c.full_name),
    '{{cpf}}', regexp_replace(c.cpf, '(\d{3})(\d{3})(\d{3})(\d{2})', '\1.\2.\3-\4')),
    '{{loja}}', coalesce(nullif(st.legal_name, ''), st.name)),
    '{{protocolo}}', a.protocol),
    '{{produto}}', coalesce(nullif(a.sale_description, ''), 'Compra no crediário')),
    '{{valor_venda}}', 'R$ ' || trim(to_char(v_sale.sale_amount_cents / 100.0, v_money))),
    '{{entrada}}', 'R$ ' || trim(to_char(v_sale.entry_cents / 100.0, v_money))),
    '{{parcelas}}', v_sale.installment_count::text),
    '{{total_parcelas}}', 'R$ ' || trim(to_char(v_sale.total_installments_cents / 100.0, v_money))),
    '{{vencimentos}}', coalesce(v_dues, '')),
    '{{multa}}', trim(to_char(s.late_fee_bps / 100.0, 'FM990D00')) || '%'),
    '{{juros}}', trim(to_char(s.late_interest_monthly_bps / 100.0, 'FM990D00')) || '% ao mês'),
    '{{credora}}', coalesce(nullif(s.beneficiary_legal_name, ''), 'CredMaisPay')),
    '{{data}}', to_char((now() at time zone 'America/Sao_Paulo')::date, 'DD/MM/YYYY'))
  into v_text
  from public.applications a
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings s
  where a.id = v_sale.application_id and s.singleton;
  version := v_template.version;
  body := v_text;
  return next;
end;
$$;
revoke all on function private.render_contract(uuid) from public;

-- New sale -> contract (only when a template exists).
create function private.create_sale_contract()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_render record;
begin
  -- Installments are inserted after the sale row in complete_sale; render at the end of the statement.
  select * into v_render from private.render_contract(new.id);
  if v_render.body is not null then
    insert into public.sale_contracts (store_id, sale_id, template_version, body, body_sha256)
    values (new.store_id, new.id, v_render.version, v_render.body, encode(extensions.digest(v_render.body, 'sha256'), 'hex'))
    on conflict (sale_id) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function private.create_sale_contract() from public;
-- Deferred to commit so the installment schedule already exists when the text is rendered.
create constraint trigger sales_create_contract after insert on public.sales
  deferrable initially deferred
  for each row execute function private.create_sale_contract();

-- Operator (admin or finance) regenerates a pending contract after a template change.
create function public.regenerate_sale_contract(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_render record;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found or v_sale.status = 'cancelled' then raise exception 'sale not active' using errcode = '22023'; end if;
  if exists (select 1 from public.sale_contracts where sale_id = p_sale_id and status = 'accepted') then
    raise exception 'contract already accepted' using errcode = '22023';
  end if;
  select * into v_render from private.render_contract(p_sale_id);
  if v_render.body is null then raise exception 'no template' using errcode = '22023'; end if;
  delete from public.sale_contracts where sale_id = p_sale_id;
  insert into public.sale_contracts (store_id, sale_id, template_version, body, body_sha256)
  values (v_sale.store_id, v_sale.id, v_render.version, v_render.body, encode(extensions.digest(v_render.body, 'sha256'), 'hex'));
end;
$$;

-- Portal: contract by token (public), and acceptance with evidence from the request headers.
create function public.portal_contract(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link public.customer_portal_links;
  v_contract public.sale_contracts;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id and status <> 'cancelled';
  if not found then return null; end if;
  return jsonb_build_object('status', v_contract.status, 'body', v_contract.body, 'sha256', v_contract.body_sha256,
    'accepted_at', v_contract.accepted_at, 'version', v_contract.template_version);
end;
$$;

create function public.portal_accept_contract(p_token text, p_full_name text, p_sha256 text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.customer_portal_links;
  v_contract public.sale_contracts;
  v_customer text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return 'invalid_link'; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return 'invalid_link'; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  -- The customer confirms the exact text shown.
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_customer from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where s.id = v_link.sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then
    return 'name_mismatch';
  end if;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1), v_headers ->> 'x-real-ip');
  update public.sale_contracts
  set status = 'accepted', accepted_at = now(), accepted_name = left(trim(p_full_name), 180),
      accepted_ip = left(trim(v_ip), 100), accepted_user_agent = left(v_headers ->> 'user-agent', 400), accepted_sha256 = v_contract.body_sha256
  where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  select v_contract.store_id, s.application_id, null, 'contract.accepted',
    jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version, 'sha256', v_contract.body_sha256, 'ip', left(trim(v_ip), 100))
  from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end;
$$;

revoke all on function public.save_contract_template(text) from public, anon;
grant execute on function public.save_contract_template(text) to authenticated;
revoke all on function public.regenerate_sale_contract(uuid) from public, anon;
grant execute on function public.regenerate_sale_contract(uuid) to authenticated;
revoke all on function public.portal_contract(text) from public;
grant execute on function public.portal_contract(text) to anon, authenticated;
revoke all on function public.portal_accept_contract(text, text, text) from public;
grant execute on function public.portal_accept_contract(text, text, text) to anon, authenticated;

-- A cancelled sale cancels its pending contract (accepted ones stay as evidence).
create function private.cancel_contract_with_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.sale_contracts set status = 'cancelled' where sale_id = new.id and status = 'pending';
  end if;
  return new;
end;
$$;
create trigger sales_cancel_contract after update of status on public.sales
  for each row execute function private.cancel_contract_with_sale();
revoke all on function private.cancel_contract_with_sale() from public;
