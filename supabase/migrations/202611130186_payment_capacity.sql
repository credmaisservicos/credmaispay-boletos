-- Payment capacity analysis (30% of the surplus after every expense), statement lines with evidence, audited human
-- adjustments, external-service budget (R$ 10 per proposal) and identity-check state. Nothing here decides a proposal.

-- 1. Expenses declared by the store at submission (monthly, integer cents). Replaced as a whole while the proposal is editable.
create table public.application_declared_expenses (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  store_id uuid not null references public.stores(id),
  category text not null check (category in ('moradia', 'alimentacao', 'servicos', 'transporte', 'saude', 'educacao', 'pensao', 'cartoes', 'emprestimos', 'outros')),
  monthly_cents bigint not null check (monthly_cents between 1 and 100000000),
  created_at timestamptz not null default now(),
  constraint declared_expenses_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id) on delete cascade,
  constraint declared_expenses_unique unique (application_id, category)
);
alter table public.application_declared_expenses enable row level security;
revoke all on public.application_declared_expenses from anon, authenticated;
grant select on public.application_declared_expenses to authenticated;
create policy declared_expenses_read on public.application_declared_expenses for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id()) and exists (select 1 from public.applications a where a.id = application_declared_expenses.application_id))
);

create or replace function public.save_declared_expenses(p_application_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_item jsonb;
begin
  if v_store is null or not (select private.store_can('vender')) then raise exception 'store access required' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 12 then raise exception 'invalid expenses' using errcode = '22023'; end if;
  perform 1 from public.applications where id = p_application_id and store_id = v_store and status in ('draft', 'needs_information') for update;
  if not found then raise exception 'application not editable' using errcode = 'P0002'; end if;
  delete from public.application_declared_expenses where application_id = p_application_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item -> 'monthly_cents') is distinct from 'number' or (v_item ->> 'monthly_cents') !~ '^[0-9]{1,9}$' then
      raise exception 'invalid expense value' using errcode = '22023';
    end if;
    insert into public.application_declared_expenses (application_id, store_id, category, monthly_cents)
    values (p_application_id, v_store, v_item ->> 'category', (v_item ->> 'monthly_cents')::bigint);
  end loop;
end; $$;
revoke all on function public.save_declared_expenses(uuid, jsonb) from public, anon;
grant execute on function public.save_declared_expenses(uuid, jsonb) to authenticated;

-- 2. Statement reading: one run per document (claimed once, bounded retries) and the lines it extracted, with evidence.
create table public.application_statement_runs (
  document_id uuid primary key references public.application_documents(id) on delete cascade,
  application_id uuid not null,
  store_id uuid not null references public.stores(id),
  status text not null default 'processing' check (status in ('processing', 'done', 'unavailable', 'failed')),
  attempts integer not null default 1 check (attempts between 1 and 3),
  line_count integer not null default 0 check (line_count >= 0),
  truncated boolean not null default false,
  model text check (model is null or length(model) <= 60),
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  summary text check (summary is null or length(summary) <= 400),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint statement_runs_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id) on delete cascade
);
create index statement_runs_application_idx on public.application_statement_runs (application_id);

create table public.application_statement_lines (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.application_documents(id) on delete cascade,
  application_id uuid not null,
  store_id uuid not null references public.stores(id),
  page integer check (page is null or page between 1 and 500),
  occurred_on date not null,
  amount_cents bigint not null check (amount_cents between 1 and 100000000000),
  direction text not null check (direction in ('in', 'out')),
  counterparty text not null default '' check (length(counterparty) <= 120),
  description text not null default '' check (length(description) <= 200),
  created_at timestamptz not null default now(),
  constraint statement_lines_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id) on delete cascade
);
create index statement_lines_application_idx on public.application_statement_lines (application_id, occurred_on);
create index statement_lines_document_idx on public.application_statement_lines (document_id);

-- 3. Human adjustments: append-only, with reason and actor. The newest one per target wins; "auto" reverts.
create table public.application_capacity_adjustments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  store_id uuid not null references public.stores(id),
  target_type text not null check (target_type in ('line', 'group', 'income', 'declared', 'extra')),
  target_key text not null check (length(target_key) between 1 and 80),
  category text not null check (category in ('exclude', 'income', 'auto', 'moradia', 'alimentacao', 'servicos', 'transporte', 'saude', 'educacao', 'pensao', 'cartoes', 'emprestimos', 'boletos', 'apostas', 'outros')),
  monthly_cents bigint check (monthly_cents is null or monthly_cents between 0 and 100000000000),
  reason text not null check (length(reason) between 3 and 300),
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint capacity_adjustments_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id) on delete cascade,
  constraint capacity_adjustments_value check (target_type not in ('income', 'extra') or category = 'auto' or monthly_cents is not null)
);
create index capacity_adjustments_application_idx on public.application_capacity_adjustments (application_id, created_at);
create function private.capacity_adjustments_immutable() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'capacity adjustments are append-only' using errcode = '55000'; end; $$;
create trigger capacity_adjustments_immutable before update or delete on public.application_capacity_adjustments
  for each row execute function private.capacity_adjustments_immutable();

create or replace function public.add_capacity_adjustment(p_application_id uuid, p_target_type text, p_target_key text, p_category text, p_monthly_cents bigint, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid;
  v_id uuid;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if length(v_reason) not between 3 and 300 then raise exception 'motivo_invalido' using errcode = '22023'; end if;
  insert into public.application_capacity_adjustments (application_id, store_id, target_type, target_key, category, monthly_cents, reason, actor_id)
  values (p_application_id, v_store, p_target_type, left(coalesce(p_target_key, ''), 80), p_category, p_monthly_cents, v_reason, (select auth.uid()))
  returning id into v_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'capacity.adjusted',
    jsonb_build_object('adjustment_id', v_id, 'target_type', p_target_type, 'category', p_category, 'monthly_cents', p_monthly_cents));
  return v_id;
end; $$;
revoke all on function public.add_capacity_adjustment(uuid, text, text, text, bigint, text) from public, anon;
grant execute on function public.add_capacity_adjustment(uuid, text, text, text, bigint, text) to authenticated;

-- 4. Versioned snapshots of the computed analysis (source documents and policy recorded). Service role writes only.
create table public.application_capacity_snapshots (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  store_id uuid not null references public.stores(id),
  version integer not null check (version >= 1),
  policy_version text not null check (length(policy_version) <= 40),
  status text not null check (status in ('incomplete', 'partial', 'ready')),
  document_ids uuid[] not null default '{}',
  income_cents bigint check (income_cents is null or income_cents >= 0),
  expenses_cents bigint not null check (expenses_cents >= 0),
  surplus_cents bigint check (surplus_cents is null or surplus_cents >= 0),
  cap_cents bigint check (cap_cents is null or cap_cents >= 0),
  result jsonb not null check (pg_column_size(result) <= 600000),
  created_at timestamptz not null default now(),
  constraint capacity_snapshots_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id) on delete cascade,
  constraint capacity_snapshots_version unique (application_id, version)
);

create or replace function public.save_capacity_snapshot(p_application_id uuid, p_policy text, p_status text, p_document_ids uuid[], p_income bigint, p_expenses bigint, p_surplus bigint, p_cap bigint, p_result jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid;
  v_last public.application_capacity_snapshots;
  v_version integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  select * into v_last from public.application_capacity_snapshots where application_id = p_application_id order by version desc limit 1;
  -- Same inputs and same outcome: no new version.
  if found and v_last.policy_version = p_policy and v_last.status = p_status and v_last.document_ids = p_document_ids
    and v_last.income_cents is not distinct from p_income and v_last.expenses_cents = p_expenses and v_last.cap_cents is not distinct from p_cap then
    return v_last.version;
  end if;
  v_version := coalesce(v_last.version, 0) + 1;
  insert into public.application_capacity_snapshots (application_id, store_id, version, policy_version, status, document_ids, income_cents, expenses_cents, surplus_cents, cap_cents, result)
  values (p_application_id, v_store, v_version, p_policy, p_status, p_document_ids, p_income, p_expenses, p_surplus, p_cap, p_result);
  return v_version;
end; $$;
revoke all on function public.save_capacity_snapshot(uuid, text, text, uuid[], bigint, bigint, bigint, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.save_capacity_snapshot(uuid, text, text, uuid[], bigint, bigint, bigint, bigint, jsonb) to service_role;

-- One reading per document: claimed atomically; a failed or abandoned run is retried at most three times.
create or replace function public.claim_statement_extraction(p_document_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_doc public.application_documents; v_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_doc from public.application_documents where id = p_document_id and active and document_type = 'bank_statement';
  if not found then return false; end if;
  insert into public.application_statement_runs as r (document_id, application_id, store_id)
  values (v_doc.id, v_doc.application_id, v_doc.store_id)
  on conflict (document_id) do update set status = 'processing', attempts = r.attempts + 1, started_at = now(), finished_at = null
    where r.attempts < 3 and (r.status = 'failed' or (r.status = 'processing' and r.started_at < now() - interval '10 minutes'))
  returning r.document_id into v_id;
  return v_id is not null;
end; $$;
revoke all on function public.claim_statement_extraction(uuid) from public, anon, authenticated;
grant execute on function public.claim_statement_extraction(uuid) to service_role;

-- 5. Identity verification (facial match with liveness by a specialised provider). No provider is homologated yet:
-- rows are written only by the server, and nothing marks 'verified' without the provider's authenticated result.
create table public.application_identity_checks (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  store_id uuid not null references public.stores(id),
  provider text not null check (length(provider) between 2 and 40),
  status text not null default 'pending' check (status in ('not_configured', 'pending', 'verified', 'failed', 'inconclusive', 'expired')),
  provider_ref text check (provider_ref is null or length(provider_ref) <= 120),
  token_hash text unique check (token_hash is null or length(token_hash) = 64),
  expires_at timestamptz,
  result jsonb not null default '{}'::jsonb check (pg_column_size(result) <= 20000),
  cost_cents bigint not null default 0 check (cost_cents >= 0),
  cost_state text not null default 'none' check (cost_state in ('none', 'reserved', 'confirmed', 'uncertain')),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint identity_checks_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id) on delete cascade,
  constraint identity_checks_verified_needs_ref check (status <> 'verified' or (provider_ref is not null and finished_at is not null))
);
create index identity_checks_application_idx on public.application_identity_checks (application_id, created_at desc);

-- Operator-only reads (credit permission) for everything that carries financial or identity evidence.
do $$
declare t text;
begin
  foreach t in array array['application_statement_runs', 'application_statement_lines', 'application_capacity_adjustments', 'application_capacity_snapshots', 'application_identity_checks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select private.operator_can(''credit'')))', t || '_operator_read', t);
  end loop;
end $$;

-- 6. External-service budget per proposal: R$ 10 for bureau and facial checks together. Computed from the records
-- themselves, so a retry cannot reset it: reserved (in flight), confirmed (done) and uncertain (the provider may have billed).
create function private.external_spend_limit_cents() returns bigint language sql immutable set search_path = '' as $$ select 1000::bigint $$;
revoke all on function private.external_spend_limit_cents() from public;

create function private.application_external_spend(p_application_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with bureau as (
    select c.status, c.error_code, c.provider_cost_cents,
      coalesce((select sum((e.value ->> 'provider')::bigint) from jsonb_each(c.item_prices) e), 0) as priced
    from public.bureau_consultations c where c.application_id = p_application_id and c.reused_from is null
  ), clean_errors as (
    -- Failures that prove the provider refused the request before billing; any other failure may have been billed.
    select b.* from bureau b where b.status = 'erro' and (b.error_code in ('saldo_insuficiente', 'limite_taxa', 'limite_concorrencia', 'not_configured', 'erro_provedor')
      or b.error_code in ('http_400', 'http_401', 'http_402', 'http_403', 'http_422'))
  )
  select jsonb_build_object(
    'reserved_cents', coalesce((select sum(priced) from bureau where status = 'processando'), 0)
      + coalesce((select sum(cost_cents) from public.application_identity_checks where application_id = p_application_id and cost_state = 'reserved'), 0),
    'confirmed_cents', coalesce((select sum(provider_cost_cents) from bureau where status = 'concluido'), 0)
      + coalesce((select sum(cost_cents) from public.application_identity_checks where application_id = p_application_id and cost_state = 'confirmed'), 0),
    'uncertain_cents', coalesce((select sum(priced) from bureau where status = 'erro') - (select coalesce(sum(priced), 0) from clean_errors), 0)
      + coalesce((select sum(cost_cents) from public.application_identity_checks where application_id = p_application_id and cost_state = 'uncertain'), 0),
    'limit_cents', private.external_spend_limit_cents()
  )
$$;
revoke all on function private.application_external_spend(uuid) from public;

create function public.application_external_spend(p_application_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) and (select auth.role()) is distinct from 'service_role' then raise exception 'operator access required' using errcode = '42501'; end if;
  return private.application_external_spend(p_application_id);
end; $$;
revoke all on function public.application_external_spend(uuid) from public, anon;
grant execute on function public.application_external_spend(uuid) to authenticated, service_role;

-- The operator pull now reserves its price inside the limit under a lock on the proposal, and returns the pull already
-- in flight (same items) instead of starting - and paying - a second one.
create or replace function public.start_operator_consultation(p_application_id uuid, p_items text[], p_fresh boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_cpf text;
  v_store uuid;
  v_prices jsonb;
  v_provider bigint;
  v_id uuid := gen_random_uuid();
  v_dup uuid;
  v_spend jsonb;
  v_source public.bureau_consultations;
  v_days integer := (select bureau_reuse_days from public.platform_settings where singleton);
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select c.cpf, a.store_id into v_cpf, v_store from public.applications a join public.customers c on c.id = a.customer_id
  where a.id = p_application_id;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  perform 1 from public.applications where id = p_application_id for update;
  v_cpf := regexp_replace(coalesce(v_cpf, ''), '\D', '', 'g');
  if not private.valid_cpf(v_cpf) then raise exception 'documento_invalido' using errcode = '22023'; end if;
  select c.id into v_dup from public.bureau_consultations c
  where c.application_id = p_application_id and c.source = 'operator' and c.status = 'processando' and c.created_at > now() - interval '2 minutes'
    and (select array_agg(x order by x) from unnest(c.items) x) = (select array_agg(x order by x) from unnest(p_items) x)
  limit 1;
  if v_dup is not null then return v_dup; end if;
  v_prices := private.bureau_price_items(p_items, 'cpf', null, 0);
  select sum((value ->> 'provider')::bigint) into v_provider from jsonb_each(v_prices);
  insert into public.bureau_consultations (id, application_id, requested_by, source, document_type, document, items, item_prices, provider_cost_cents)
  values (v_id, p_application_id, (select auth.uid()), 'operator', 'cpf', v_cpf, p_items, v_prices, v_provider);
  if not coalesce(p_fresh, false) then
    v_source := private.bureau_reuse_source(v_cpf, p_items, coalesce(v_days, 0));
    if v_source.id is not null then perform private.bureau_apply_reuse(v_id, v_source, p_items); end if;
  end if;
  v_spend := private.application_external_spend(p_application_id);
  if (v_spend ->> 'reserved_cents')::bigint + (v_spend ->> 'confirmed_cents')::bigint + (v_spend ->> 'uncertain_cents')::bigint > private.external_spend_limit_cents() then
    raise exception 'orcamento_excedido' using errcode = '22023';
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'bureau.consulted', jsonb_build_object('consultation_id', v_id, 'items', p_items,
    'provider_cost_cents', case when v_source.id is null then v_provider else 0 end, 'reused_from', v_source.id));
  return v_id;
end; $$;
revoke all on function public.start_operator_consultation(uuid, text[], boolean) from public, anon;
grant execute on function public.start_operator_consultation(uuid, text[], boolean) to authenticated;
