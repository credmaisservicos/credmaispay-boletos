-- Credit-bureau consultations (ecredpro): a prepaid tool for the stores and a pull paid by CredMaisPay in the
-- application analysis. Balance and consultations change only through the functions below; the provider is
-- called only by server code. Results are never sent to the AI review.

-- 1. Settings: markup over the provider price per item (bps), default items for the analysis, global switch.
alter table public.platform_settings
  add column bureau_markup_bps integer not null default 5000 check (bureau_markup_bps between 0 and 50000),
  add column bureau_store_enabled boolean not null default true,
  add column bureau_default_items text[] not null default '{credcadastral,cenprot,cpf_receita}'
    check (cardinality(bureau_default_items) <= 15);
grant select (bureau_markup_bps, bureau_store_enabled, bureau_default_items) on public.platform_settings to authenticated;

-- 2. Catalog cache (provider prices in cents). Refreshed at most daily by the cron or on demand by an admin.
create table public.bureau_items (
  code text primary key check (code ~ '^[a-z0-9_]{2,60}$'),
  name text not null check (length(name) between 1 and 160),
  price_cents bigint not null check (price_cents between 0 and 10000000),
  documents text[] not null default '{cpf}' check (documents <@ array['cpf', 'cnpj']::text[] and cardinality(documents) >= 1),
  requires_cep boolean not null default false,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.bureau_items enable row level security;
revoke all on public.bureau_items from anon, authenticated;
grant select on public.bureau_items to authenticated;
create policy bureau_items_read on public.bureau_items for select to authenticated using (true);

-- Known items and prices (R$) until the first catalog refresh; updated_at in the past forces that refresh.
insert into public.bureau_items (code, name, price_cents, documents, requires_cep, updated_at) values
  ('cpf_receita', 'Situação do CPF na Receita', 30, '{cpf}', false, now() - interval '2 days'),
  ('cenprot', 'Protestos em cartório (CENPROT)', 70, '{cpf,cnpj}', false, now() - interval '2 days'),
  ('credcadastral', 'Score e pendências SCPC (básico)', 180, '{cpf}', false, now() - interval '2 days'),
  ('serasa_premium', 'Serasa + SPC + SCPC com score', 650, '{cpf}', false, now() - interval '2 days'),
  ('ic_bacen', 'Score BACEN SCR', 600, '{cpf}', false, now() - interval '2 days'),
  ('boavista', 'Boa Vista', 500, '{cpf,cnpj}', false, now() - interval '2 days'),
  ('quod', 'Quod', 600, '{cpf,cnpj}', false, now() - interval '2 days'),
  ('risco_cnpj', 'Score e restrições do CNPJ', 500, '{cnpj}', false, now() - interval '2 days'),
  ('cadin', 'CADIN', 110, '{cpf,cnpj}', false, now() - interval '2 days'),
  ('ccf', 'Cheques sem fundo (CCF)', 110, '{cpf,cnpj}', false, now() - interval '2 days'),
  ('processos', 'Processos judiciais', 360, '{cpf,cnpj}', false, now() - interval '2 days'),
  ('renda_presumida', 'Renda presumida', 180, '{cpf}', true, now() - interval '2 days'),
  ('analise_credito_completa', 'Análise de crédito completa (pacote)', 3000, '{cpf}', false, now() - interval '2 days'),
  ('analise_credito_empresa', 'Análise de crédito da empresa (pacote)', 1400, '{cnpj}', false, now() - interval '2 days');

-- Upsert from the provider catalog: service role (cron) or operator admin.
create or replace function public.sync_bureau_items(p_items jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' and not (select private.operator_can('admin')) then
    raise exception 'admin access required' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 200 then
    raise exception 'invalid catalog' using errcode = '22023';
  end if;
  insert into public.bureau_items (code, name, price_cents, documents, requires_cep, active, updated_at)
  select i.code, left(i.name, 160), i.price_cents, i.documents, i.requires_cep, true, now()
  from jsonb_to_recordset(p_items) as i(code text, name text, price_cents bigint, documents text[], requires_cep boolean)
  on conflict (code) do update set name = excluded.name, price_cents = excluded.price_cents, documents = excluded.documents,
    requires_cep = excluded.requires_cep, active = true, updated_at = now();
  get diagnostics v_count = row_count;
  update public.bureau_items set active = false, updated_at = now()
  where code not in (select i.code from jsonb_to_recordset(p_items) as i(code text)) and active;
  return v_count;
end; $$;
revoke all on function public.sync_bureau_items(jsonb) from public, anon;
grant execute on function public.sync_bureau_items(jsonb) to authenticated, service_role;

-- Store price of one item: provider price + markup, rounded half up to the cent.
create or replace function private.bureau_store_price(p_price_cents bigint, p_markup_bps integer)
returns bigint language sql immutable set search_path = '' as $$
  select (p_price_cents * (10000 + p_markup_bps) + 5000) / 10000
$$;
revoke all on function private.bureau_store_price(bigint, integer) from public;

-- 3. Balance and ledger. Read by the store (any member) and operators; written by functions only.
create table public.store_credit_balances (
  store_id uuid primary key references public.stores(id),
  balance_cents bigint not null default 0 check (balance_cents between 0 and 99999999999),
  updated_at timestamptz not null default now()
);
alter table public.store_credit_balances enable row level security;
revoke all on public.store_credit_balances from anon, authenticated;
grant select on public.store_credit_balances to authenticated;
create policy store_credit_balances_read on public.store_credit_balances for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Pix top-ups (minimum R$ 50). The bank webhook credits the balance once (status open -> paid).
create table public.store_credit_topups (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  amount_cents bigint not null check (amount_cents between 5000 and 1000000),
  status text not null default 'open' check (status in ('open', 'paid')),
  charge_id text unique check (charge_id is null or length(charge_id) <= 120),
  pix_copy_paste text check (pix_copy_paste is null or length(pix_copy_paste) <= 1000),
  charge_expires_at timestamptz,
  paid_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index store_credit_topups_store_idx on public.store_credit_topups (store_id, created_at desc);
alter table public.store_credit_topups enable row level security;
revoke all on public.store_credit_topups from anon, authenticated;
grant select on public.store_credit_topups to authenticated;
create policy store_credit_topups_read on public.store_credit_topups for select to authenticated
  using ((select private.is_operator()) or (store_id = (select private.current_store_id()) and (select private.store_can('financeiro'))));

-- 4. Consultations. store_id null = paid by CredMaisPay (operator pull in an analysis).
create table public.bureau_consultations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid references public.stores(id),
  application_id uuid references public.applications(id),
  requested_by uuid not null references auth.users(id),
  source text not null check (source in ('store', 'operator')),
  document_type text not null check (document_type in ('cpf', 'cnpj')),
  document text not null check (document ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$'),
  cep text check (cep is null or cep ~ '^[0-9]{8}$'),
  items text[] not null check (cardinality(items) between 1 and 15),
  -- Prices at the time of the request: {"code": {"provider": cents, "store": cents}}. Refunds use these.
  item_prices jsonb not null check (jsonb_typeof(item_prices) = 'object'),
  provider_id text unique check (provider_id is null or length(provider_id) <= 120),
  status text not null default 'processando' check (status in ('processando', 'concluido', 'erro')),
  provider_cost_cents bigint not null default 0 check (provider_cost_cents >= 0),
  charged_cents bigint not null default 0 check (charged_cents >= 0),
  refunded_cents bigint not null default 0 check (refunded_cents >= 0 and refunded_cents <= charged_cents),
  results jsonb check (results is null or pg_column_size(results) <= 2000000),
  error_code text check (error_code is null or length(error_code) <= 60),
  sandbox boolean not null default false,
  consent_at timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint bureau_consultations_source_shape check (
    (source = 'store' and store_id is not null and application_id is null and consent_at is not null)
    or (source = 'operator' and store_id is null and application_id is not null and charged_cents = 0)),
  constraint bureau_consultations_finished check ((status = 'processando') = (finished_at is null))
);
create index bureau_consultations_store_idx on public.bureau_consultations (store_id, created_at desc) where store_id is not null;
create index bureau_consultations_application_idx on public.bureau_consultations (application_id, created_at desc) where application_id is not null;
create index bureau_consultations_pending_idx on public.bureau_consultations (created_at) where status = 'processando';
alter table public.bureau_consultations enable row level security;
revoke all on public.bureau_consultations from anon, authenticated;
grant select on public.bureau_consultations to authenticated;
create policy bureau_consultations_read on public.bureau_consultations for select to authenticated
  using ((select private.is_operator())
    or (store_id = (select private.current_store_id()) and ((select private.store_can('vender')) or (select private.store_can('financeiro')))));

create table public.store_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  kind text not null check (kind in ('topup', 'consulta', 'estorno', 'ajuste')),
  amount_cents bigint not null check (amount_cents <> 0),
  balance_after_cents bigint not null check (balance_after_cents >= 0),
  consultation_id uuid references public.bureau_consultations(id),
  topup_id uuid references public.store_credit_topups(id),
  reason text check (reason is null or length(reason) <= 300),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint store_credit_ledger_kind_refs check (
    (kind = 'topup' and topup_id is not null and amount_cents > 0)
    or (kind = 'consulta' and consultation_id is not null and amount_cents < 0)
    or (kind = 'estorno' and consultation_id is not null and amount_cents > 0)
    or (kind = 'ajuste' and reason is not null))
);
create index store_credit_ledger_store_idx on public.store_credit_ledger (store_id, created_at desc);
-- One credit per top-up (the webhook can repeat).
create unique index store_credit_ledger_topup_key on public.store_credit_ledger (topup_id) where topup_id is not null;
alter table public.store_credit_ledger enable row level security;
revoke all on public.store_credit_ledger from anon, authenticated;
grant select on public.store_credit_ledger to authenticated;
create policy store_credit_ledger_read on public.store_credit_ledger for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Moves the balance and writes the ledger row in the same step. Refuses a negative balance.
create or replace function private.store_credit_move(p_store_id uuid, p_kind text, p_amount_cents bigint,
  p_consultation_id uuid, p_topup_id uuid, p_reason text, p_actor uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_balance bigint;
begin
  insert into public.store_credit_balances (store_id) values (p_store_id) on conflict (store_id) do nothing;
  select balance_cents into v_balance from public.store_credit_balances where store_id = p_store_id for update;
  if v_balance + p_amount_cents < 0 then raise exception 'saldo_insuficiente' using errcode = 'P0001'; end if;
  update public.store_credit_balances set balance_cents = v_balance + p_amount_cents, updated_at = now()
  where store_id = p_store_id returning balance_cents into v_balance;
  insert into public.store_credit_ledger (store_id, kind, amount_cents, balance_after_cents, consultation_id, topup_id, reason, created_by)
  values (p_store_id, p_kind, p_amount_cents, v_balance, p_consultation_id, p_topup_id, p_reason, p_actor);
  return v_balance;
end; $$;
revoke all on function private.store_credit_move(uuid, text, bigint, uuid, uuid, text, uuid) from public, anon, authenticated;

-- Validates the items for the document and returns {"code": {"provider", "store"}}. Raises on any problem.
create or replace function private.bureau_price_items(p_items text[], p_document_type text, p_cep text, p_markup_bps integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_prices jsonb := '{}'::jsonb; v_item public.bureau_items; v_code text;
begin
  if p_items is null or cardinality(p_items) = 0 or cardinality(p_items) > 15
    or cardinality(p_items) <> (select count(distinct x) from unnest(p_items) x) then
    raise exception 'itens_invalidos' using errcode = '22023';
  end if;
  foreach v_code in array p_items loop
    select * into v_item from public.bureau_items where code = v_code and active;
    if not found or not (p_document_type = any (v_item.documents)) then raise exception 'itens_invalidos' using errcode = '22023'; end if;
    if v_item.requires_cep and p_cep is null then raise exception 'cep_obrigatorio' using errcode = '22023'; end if;
    v_prices := v_prices || jsonb_build_object(v_code, jsonb_build_object('provider', v_item.price_cents,
      'store', private.bureau_store_price(v_item.price_cents, p_markup_bps)));
  end loop;
  return v_prices;
end; $$;
revoke all on function private.bureau_price_items(text[], text, text, integer) from public, anon, authenticated;

-- 5. Store: validates, debits the balance and records the consultation before the provider is called.
create or replace function public.start_store_consultation(p_document text, p_items text[], p_cep text, p_consent boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_settings public.platform_settings;
  v_doc text := upper(regexp_replace(coalesce(p_document, ''), '[^0-9A-Za-z]', '', 'g'));
  v_type text;
  v_cep text := nullif(regexp_replace(coalesce(p_cep, ''), '\D', '', 'g'), '');
  v_prices jsonb;
  v_total bigint;
  v_provider bigint;
  v_id uuid := gen_random_uuid();
begin
  if v_store is null or not (select private.store_can('vender')) then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_settings from public.platform_settings where singleton;
  if not v_settings.bureau_store_enabled then raise exception 'consulta_desligada' using errcode = '22023'; end if;
  if p_consent is not true then raise exception 'consentimento_obrigatorio' using errcode = '22023'; end if;
  if v_doc ~ '^[0-9]{11}$' and private.valid_cpf(v_doc) then v_type := 'cpf';
  elsif v_doc ~ '^[0-9A-Z]{12}[0-9]{2}$' and private.valid_cnpj(v_doc) then v_type := 'cnpj';
  else raise exception 'documento_invalido' using errcode = '22023'; end if;
  if v_cep is not null and v_cep !~ '^[0-9]{8}$' then raise exception 'cep_invalido' using errcode = '22023'; end if;

  v_prices := private.bureau_price_items(p_items, v_type, v_cep, v_settings.bureau_markup_bps);
  select sum((value ->> 'store')::bigint), sum((value ->> 'provider')::bigint) into v_total, v_provider from jsonb_each(v_prices);

  insert into public.bureau_consultations (id, store_id, requested_by, source, document_type, document, cep, items, item_prices,
    provider_cost_cents, charged_cents, consent_at)
  values (v_id, v_store, (select auth.uid()), 'store', v_type, v_doc, v_cep, p_items, v_prices, v_provider, v_total, now());
  if v_total > 0 then
    perform private.store_credit_move(v_store, 'consulta', -v_total, v_id, null, null, (select auth.uid()));
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'bureau.consulted', jsonb_build_object('consultation_id', v_id, 'document_type', v_type,
    'items', p_items, 'charged_cents', v_total, 'consent', true));
  return v_id;
end; $$;
revoke all on function public.start_store_consultation(text, text[], text, boolean) from public, anon;
grant execute on function public.start_store_consultation(text, text[], text, boolean) to authenticated;

-- 6. Operator (credit role): consultation of the application's customer CPF, paid by CredMaisPay.
create or replace function public.start_operator_consultation(p_application_id uuid, p_items text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_cpf text;
  v_store uuid;
  v_prices jsonb;
  v_provider bigint;
  v_id uuid := gen_random_uuid();
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select c.cpf, a.store_id into v_cpf, v_store from public.applications a join public.customers c on c.id = a.customer_id
  where a.id = p_application_id;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  v_cpf := regexp_replace(coalesce(v_cpf, ''), '\D', '', 'g');
  if not private.valid_cpf(v_cpf) then raise exception 'documento_invalido' using errcode = '22023'; end if;
  v_prices := private.bureau_price_items(p_items, 'cpf', null, 0);
  select sum((value ->> 'provider')::bigint) into v_provider from jsonb_each(v_prices);
  insert into public.bureau_consultations (id, application_id, requested_by, source, document_type, document, items, item_prices, provider_cost_cents)
  values (v_id, p_application_id, (select auth.uid()), 'operator', 'cpf', v_cpf, p_items, v_prices, v_provider);
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'bureau.consulted', jsonb_build_object('consultation_id', v_id, 'items', p_items,
    'provider_cost_cents', v_provider));
  return v_id;
end; $$;
revoke all on function public.start_operator_consultation(uuid, text[]) from public, anon;
grant execute on function public.start_operator_consultation(uuid, text[]) to authenticated;

-- 7. Server only (service role): provider id after the request, and the final result with refunds applied once.
create or replace function public.attach_consultation_provider(p_id uuid, p_provider_id text, p_sandbox boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_provider_id is null or length(p_provider_id) > 120 then raise exception 'invalid provider id' using errcode = '22023'; end if;
  update public.bureau_consultations set provider_id = p_provider_id, sandbox = coalesce(p_sandbox, false)
  where id = p_id and status = 'processando' and provider_id is null;
  if not found then raise exception 'consultation not pending' using errcode = '22023'; end if;
end; $$;
revoke all on function public.attach_consultation_provider(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.attach_consultation_provider(uuid, text, boolean) to service_role;

-- p_status 'erro' refunds everything; 'concluido' refunds the store price of p_failed_items. Returns the
-- refunded cents, or null when the consultation was already finished (idempotent).
create or replace function public.finish_consultation(p_id uuid, p_status text, p_results jsonb, p_provider_cost_cents bigint,
  p_failed_items text[], p_error_code text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_row public.bureau_consultations; v_refund bigint;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_status not in ('concluido', 'erro') or p_provider_cost_cents is null or p_provider_cost_cents < 0 then
    raise exception 'invalid result' using errcode = '22023';
  end if;
  select * into v_row from public.bureau_consultations where id = p_id for update;
  if not found then raise exception 'consultation not found' using errcode = 'P0002'; end if;
  if v_row.status <> 'processando' then return null; end if;

  if p_status = 'erro' then
    v_refund := v_row.charged_cents;
  else
    select coalesce(sum((v_row.item_prices -> f ->> 'store')::bigint), 0) into v_refund
    from (select distinct f from unnest(coalesce(p_failed_items, '{}')) f where f = any (v_row.items)) failed;
    v_refund := least(v_refund, v_row.charged_cents);
  end if;
  if v_row.source = 'operator' then v_refund := 0; end if;

  update public.bureau_consultations
  set status = p_status, results = p_results, provider_cost_cents = p_provider_cost_cents, refunded_cents = v_refund,
      error_code = left(p_error_code, 60), finished_at = now()
  where id = p_id;
  if v_refund > 0 then
    perform private.store_credit_move(v_row.store_id, 'estorno', v_refund, p_id, null, null, null);
  end if;
  return v_refund;
end; $$;
revoke all on function public.finish_consultation(uuid, text, jsonb, bigint, text[], text) from public, anon, authenticated;
grant execute on function public.finish_consultation(uuid, text, jsonb, bigint, text[], text) to service_role;

-- 8. Top-up by Pix: the store (admin or finance) asks, the server attaches the charge with the service role.
create or replace function public.create_store_credit_topup(p_amount_cents bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_id uuid;
begin
  if v_store is null or not (select private.store_can('financeiro')) then raise exception 'store access required' using errcode = '42501'; end if;
  if p_amount_cents is null or p_amount_cents not between 5000 and 1000000 then raise exception 'valor_invalido' using errcode = '22023'; end if;
  insert into public.store_credit_topups (store_id, amount_cents, created_by) values (v_store, p_amount_cents, (select auth.uid()))
  returning id into v_id;
  return v_id;
end; $$;
revoke all on function public.create_store_credit_topup(bigint) from public, anon;
grant execute on function public.create_store_credit_topup(bigint) to authenticated;

create or replace function public.attach_store_credit_topup_charge(p_topup_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_topup public.store_credit_topups;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_topup from public.store_credit_topups where id = p_topup_id for update;
  if not found then raise exception 'topup not found' using errcode = 'P0002'; end if;
  if v_topup.status <> 'open' or v_topup.charge_id is not null then raise exception 'topup already has a charge' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.store_credit_topups set charge_id = p_charge_id, pix_copy_paste = p_copy_paste, charge_expires_at = p_expires_at where id = v_topup.id;
end; $$;
revoke all on function public.attach_store_credit_topup_charge(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.attach_store_credit_topup_charge(uuid, text, text, timestamptz) to service_role;

-- 9. Admin manual adjustment (positive or negative), with reason and audit.
create or replace function public.adjust_store_credit(p_store_id uuid, p_amount_cents bigint, p_reason text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_reason text := nullif(trim(coalesce(p_reason, '')), ''); v_balance bigint;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_amount_cents is null or p_amount_cents = 0 or abs(p_amount_cents) > 10000000 then raise exception 'valor_invalido' using errcode = '22023'; end if;
  if v_reason is null or length(v_reason) not between 3 and 300 then raise exception 'motivo_invalido' using errcode = '22023'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'store not found' using errcode = 'P0002'; end if;
  v_balance := private.store_credit_move(p_store_id, 'ajuste', p_amount_cents, null, null, v_reason, (select auth.uid()));
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'bureau.balance_adjusted', jsonb_build_object('amount_cents', p_amount_cents, 'reason', v_reason, 'balance_cents', v_balance));
  return v_balance;
end; $$;
revoke all on function public.adjust_store_credit(uuid, bigint, text) from public, anon;
grant execute on function public.adjust_store_credit(uuid, bigint, text) to authenticated;

-- 10. Admin settings for the bureau.
create or replace function public.set_bureau_settings(p_markup_bps integer, p_store_enabled boolean, p_default_items text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_markup_bps is null or p_markup_bps not between 0 and 50000 or p_store_enabled is null or p_default_items is null
    or cardinality(p_default_items) > 15
    or exists (select 1 from unnest(p_default_items) x where not exists (select 1 from public.bureau_items i where i.code = x and 'cpf' = any (i.documents))) then
    raise exception 'invalid bureau settings' using errcode = '22023';
  end if;
  update public.platform_settings
  set bureau_markup_bps = p_markup_bps, bureau_store_enabled = p_store_enabled, bureau_default_items = p_default_items,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end; $$;
revoke all on function public.set_bureau_settings(integer, boolean, text[]) from public, anon;
grant execute on function public.set_bureau_settings(integer, boolean, text[]) to authenticated;

-- 11. Bank webhook: a paid top-up credits the store once. Same body as before plus the top-up branch.
create or replace function public.record_provider_payment(
  p_provider text,
  p_event_id text,
  p_charge_id text,
  p_amount_cents bigint,
  p_paid_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_installment public.installments;
  v_sale public.sales;
  v_fee public.store_fees;
  v_topup public.store_credit_topups;
  v_application_id uuid;
  v_outcome text;
begin
  if p_provider is null or p_event_id is null or p_charge_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;

  insert into public.provider_webhook_events (provider, event_id)
  values (p_provider, p_event_id)
  on conflict (provider, event_id) do nothing
  returning id into v_event_id;
  if v_event_id is null then return 'duplicate'; end if;

  select * into v_installment from public.installments where provider_charge_id = p_charge_id for update;
  if found then
    select application_id into v_application_id from public.sales where id = v_installment.sale_id;
    if v_installment.status = 'paid' then
      v_outcome := 'already_paid';
    elsif v_installment.status = 'cancelled' then
      v_outcome := 'installment_cancelled';
    elsif p_amount_cents < v_installment.amount_cents then
      v_outcome := 'amount_below_installment';
      insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
      values (v_installment.store_id, v_application_id, null, 'payment.amount_mismatch',
        jsonb_build_object('installment_id', v_installment.id, 'expected_cents', v_installment.amount_cents, 'received_cents', p_amount_cents));
    else
      perform private.settle_installment(v_installment.id, p_paid_at, 'installment.paid', null, jsonb_build_object('method', 'bank'));
      -- Amount above the installment = late charges kept by CredMaisPay (the payout is unchanged).
      update public.installments set paid_amount_cents = p_amount_cents, late_charges_cents = greatest(p_amount_cents - v_installment.amount_cents, 0) where id = v_installment.id;
      v_outcome := 'installment_paid';
    end if;
  else
    select * into v_sale from public.sales where entry_charge_id = p_charge_id for update;
    if found then
      if v_sale.entry_status = 'paid' then
        v_outcome := 'already_paid';
      elsif v_sale.entry_status <> 'pending' then
        v_outcome := 'entry_not_pending';
      elsif p_amount_cents < v_sale.entry_cents then
        v_outcome := 'amount_below_entry';
        insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
        values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
          jsonb_build_object('sale_id', v_sale.id, 'expected_cents', v_sale.entry_cents, 'received_cents', p_amount_cents));
      else
        perform private.settle_entry(v_sale.id, p_paid_at, 'entry.paid', null, jsonb_build_object('method', 'bank'));
        v_outcome := 'entry_paid';
      end if;
    else
      select * into v_fee from public.store_fees where charge_id = p_charge_id for update;
      if found then
        if v_fee.status = 'paid' then
          v_outcome := 'already_paid';
        elsif v_fee.status <> 'open' then
          v_outcome := 'fee_not_open';
        elsif p_amount_cents < v_fee.amount_cents then
          v_outcome := 'amount_below_fee';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_fee.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('fee_id', v_fee.id, 'expected_cents', v_fee.amount_cents, 'received_cents', p_amount_cents));
        else
          update public.store_fees set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_method = 'bank' where id = v_fee.id;
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_fee.store_id, null, 'fee.paid', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'method', 'bank'));
          v_outcome := 'fee_paid';
        end if;
      else
        select * into v_topup from public.store_credit_topups where charge_id = p_charge_id for update;
        if not found then
          v_outcome := 'unknown_charge';
        elsif v_topup.status = 'paid' then
          v_outcome := 'already_paid';
        elsif p_amount_cents < v_topup.amount_cents then
          v_outcome := 'amount_below_topup';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_topup.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('topup_id', v_topup.id, 'expected_cents', v_topup.amount_cents, 'received_cents', p_amount_cents));
        else
          update public.store_credit_topups set status = 'paid', paid_at = coalesce(p_paid_at, now()) where id = v_topup.id;
          perform private.store_credit_move(v_topup.store_id, 'topup', v_topup.amount_cents, null, v_topup.id, null, null);
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_topup.store_id, null, 'bureau.topup_paid', jsonb_build_object('topup_id', v_topup.id, 'amount_cents', v_topup.amount_cents));
          v_outcome := 'topup_paid';
        end if;
      end if;
    end if;
  end if;

  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_event_id;
  return v_outcome;
end;
$$;
revoke all on function public.record_provider_payment(text, text, text, bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.record_provider_payment(text, text, text, bigint, timestamptz) to service_role;
