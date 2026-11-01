-- Store panel features: staff visibility, customer self-service form (public store page), saved
-- products, counter contract acceptance, CPF lookup, team performance, receivables calendar,
-- portfolio health, repurchase candidates, cancellation requests and application messages.

-- ---------------------------------------------------------------------------------------------
-- Notification events
alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message', 'store.payout_changed', 'document.flagged', 'collection.promise_broken', 'upload.received',
  'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided'
]));

-- ---------------------------------------------------------------------------------------------
-- 6. Staff visibility: when enabled, store staff only see the applications they created (and the
-- customers, sales, installments and documents of those applications). The store admin sees all.
alter table public.stores add column staff_sees_own_only boolean not null default false;
grant select (staff_sees_own_only) on public.stores to authenticated;
create index if not exists applications_store_created_by_idx on public.applications (store_id, created_by);
create index if not exists applications_customer_idx on public.applications (customer_id);

create or replace function private.store_sees_all()
returns boolean language sql stable security definer set search_path = '' as $$
  select (select private.is_store_admin())
    or not coalesce((select s.staff_sees_own_only from public.stores s where s.id = (select private.current_store_id())), false)
$$;
revoke all on function private.store_sees_all() from public, anon;
grant execute on function private.store_sees_all() to authenticated;

drop policy applications_read on public.applications;
create policy applications_read on public.applications for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id()) and ((select private.store_sees_all()) or created_by = (select auth.uid())))
);
drop policy applications_update on public.applications;
create policy applications_update on public.applications for update to authenticated
  using (store_id = (select private.current_store_id()) and status = any (array['draft', 'needs_information'])
    and ((select private.store_sees_all()) or created_by = (select auth.uid())))
  with check (store_id = (select private.current_store_id()) and status = any (array['draft', 'needs_information'])
    and ((select private.store_sees_all()) or created_by = (select auth.uid())));

drop policy customers_read on public.customers;
create policy customers_read on public.customers for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id()) and (
    (select private.store_sees_all()) or created_by = (select auth.uid())
    or exists (select 1 from public.applications a where a.customer_id = customers.id and a.created_by = (select auth.uid()))))
);

drop policy sales_read on public.sales;
create policy sales_read on public.sales for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id()) and (
    (select private.store_sees_all())
    or exists (select 1 from public.applications a where a.id = sales.application_id and a.created_by = (select auth.uid()))))
);

drop policy installments_read on public.installments;
create policy installments_read on public.installments for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id()) and (
    (select private.store_sees_all())
    or exists (select 1 from public.sales s join public.applications a on a.id = s.application_id
      where s.id = installments.sale_id and a.created_by = (select auth.uid()))))
);

drop policy application_documents_read on public.application_documents;
create policy application_documents_read on public.application_documents for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id()) and (
    (select private.store_sees_all())
    or exists (select 1 from public.applications a where a.id = application_documents.application_id and a.created_by = (select auth.uid()))))
);

create or replace function public.set_staff_visibility(p_own_only boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  update public.stores set staff_sees_own_only = coalesce(p_own_only, false) where id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.staff_visibility', jsonb_build_object('own_only', coalesce(p_own_only, false)));
end; $$;
revoke all on function public.set_staff_visibility(boolean) from public, anon;
grant execute on function public.set_staff_visibility(boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2 / 10. Customer self-service form from the store's public page (/ficha/<slug>)
create table public.pre_applications (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  upload_session_id uuid references public.upload_sessions(id) on delete set null,
  status text not null default 'new' check (status in ('new', 'opened', 'converted', 'discarded')),
  full_name text not null check (length(full_name) between 3 and 180),
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  birth_date date,
  phone text not null check (length(phone) between 10 and 20),
  email text check (email is null or length(email) <= 254),
  postal_code text check (postal_code is null or length(postal_code) <= 12),
  address_line text check (address_line is null or length(address_line) <= 180),
  address_number text check (address_number is null or length(address_number) <= 30),
  address_complement text check (address_complement is null or length(address_complement) <= 100),
  neighborhood text check (neighborhood is null or length(neighborhood) <= 100),
  city text check (city is null or length(city) <= 100),
  state text check (state is null or state ~ '^[A-Z]{2}$'),
  occupation text check (occupation is null or length(occupation) <= 120),
  monthly_income_cents bigint check (monthly_income_cents is null or monthly_income_cents between 0 and 99999999999),
  product text check (product is null or length(product) <= 200),
  amount_cents bigint check (amount_cents is null or amount_cents between 1 and 99999999999),
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  handled_by uuid references auth.users(id),
  handled_at timestamptz
);
create index pre_applications_store_idx on public.pre_applications (store_id, status, created_at desc);
create index pre_applications_cpf_idx on public.pre_applications (cpf, created_at desc);
alter table public.pre_applications enable row level security;
revoke all on public.pre_applications from anon, authenticated;
grant select on public.pre_applications to authenticated;
create policy pre_applications_read on public.pre_applications for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Public data of an active store for its page (no private data).
create or replace function public.public_store_page(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', s.name, 'city', s.city, 'state', s.state, 'segment', s.segment,
    'whatsapp', coalesce(nullif(s.whatsapp, ''), s.phone))
  from public.stores s where s.slug = lower(p_slug) and s.active
$$;
revoke all on function public.public_store_page(text) from public;
grant execute on function public.public_store_page(text) to anon, authenticated;

-- Service only: the route handler validates the request, hashes the upload token and calls this.
create or replace function public.submit_pre_application(p_slug text, p_data jsonb, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store public.stores;
  v_cpf text := regexp_replace(coalesce(p_data ->> 'cpf', ''), '\D', '', 'g');
  v_session uuid;
  v_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_store from public.stores where slug = lower(p_slug) and active;
  if not found then return jsonb_build_object('error', 'store_not_found'); end if;
  if not private.valid_cpf(v_cpf) then return jsonb_build_object('error', 'invalid_cpf'); end if;
  if (select count(*) from public.pre_applications where cpf = v_cpf and store_id = v_store.id and created_at > now() - interval '1 day') >= 3
    or (select count(*) from public.pre_applications where store_id = v_store.id and created_at > now() - interval '1 hour') >= 40 then
    return jsonb_build_object('error', 'too_many');
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  insert into public.upload_sessions (store_id, token_hash, created_by, expires_at)
  values (v_store.id, p_token_hash, null, now() + interval '3 days') returning id into v_session;
  insert into public.pre_applications (store_id, upload_session_id, full_name, cpf, birth_date, phone, email, postal_code, address_line,
    address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, product, amount_cents, consent_at)
  values (v_store.id, v_session, left(trim(p_data ->> 'full_name'), 180), v_cpf, nullif(p_data ->> 'birth_date', '')::date,
    left(regexp_replace(coalesce(p_data ->> 'phone', ''), '\D', '', 'g'), 20), nullif(left(trim(p_data ->> 'email'), 254), ''),
    nullif(left(regexp_replace(coalesce(p_data ->> 'postal_code', ''), '\D', '', 'g'), 12), ''), nullif(left(trim(p_data ->> 'address_line'), 180), ''),
    nullif(left(trim(p_data ->> 'address_number'), 30), ''), nullif(left(trim(p_data ->> 'address_complement'), 100), ''),
    nullif(left(trim(p_data ->> 'neighborhood'), 100), ''), nullif(left(trim(p_data ->> 'city'), 100), ''), nullif(upper(trim(p_data ->> 'state')), ''),
    nullif(left(trim(p_data ->> 'occupation'), 120), ''), nullif(p_data ->> 'monthly_income_cents', '')::bigint,
    nullif(left(trim(p_data ->> 'product'), 200), ''), nullif(p_data ->> 'amount_cents', '')::bigint, now())
  returning id into v_id;
  perform private.notify_store(v_store.id, 'pre_application.received', '/loja/fichas', null,
    jsonb_build_object('name', split_part(trim(p_data ->> 'full_name'), ' ', 1)));
  return jsonb_build_object('id', v_id, 'store_name', v_store.name);
end; $$;
revoke all on function public.submit_pre_application(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_pre_application(text, jsonb, text) to service_role;

create or replace function public.set_pre_application_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if p_status not in ('opened', 'converted', 'discarded') then raise exception 'invalid status' using errcode = '22023'; end if;
  update public.pre_applications
  set status = case when p_status = 'opened' and status <> 'new' then status else p_status end,
      handled_by = (select auth.uid()), handled_at = now()
  where id = p_id and store_id = v_store;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
end; $$;
revoke all on function public.set_pre_application_status(uuid, text) from public, anon;
grant execute on function public.set_pre_application_status(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Saved products and plans
create table public.store_products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  name text not null check (length(trim(name)) between 2 and 120),
  price_cents bigint not null check (price_cents between 1 and 99999999999),
  entry_cents bigint not null default 0 check (entry_cents >= 0),
  installment_count integer not null default 6 check (installment_count between 1 and 48),
  payment_frequency text not null default 'monthly' check (payment_frequency in ('monthly', 'weekly', 'fortnightly')),
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_products_entry_below_price check (entry_cents < price_cents)
);
create index store_products_store_idx on public.store_products (store_id, active, name);
alter table public.store_products enable row level security;
revoke all on public.store_products from anon, authenticated;
grant select, insert, update, delete on public.store_products to authenticated;
create policy store_products_read on public.store_products for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));
create policy store_products_insert on public.store_products for insert to authenticated
  with check (store_id = (select private.current_store_id()) and (select private.is_store_admin()) and created_by = (select auth.uid()));
create policy store_products_update on public.store_products for update to authenticated
  using (store_id = (select private.current_store_id()) and (select private.is_store_admin()))
  with check (store_id = (select private.current_store_id()) and (select private.is_store_admin()));
create policy store_products_delete on public.store_products for delete to authenticated
  using (store_id = (select private.current_store_id()) and (select private.is_store_admin()));

-- ---------------------------------------------------------------------------------------------
-- 4. Contract accepted at the store counter (customer's device not needed). Only after the
-- customer confirmed the verification code (sent to their own phone/e-mail) in the last 24 hours.
create or replace function public.store_counter_accept_contract(p_sale_id uuid, p_full_name text, p_sha256 text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_sale public.sales;
  v_contract public.sale_contracts;
  v_customer text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return 'not_found'; end if;
  if not (select private.store_sees_all()) and not exists (select 1 from public.applications a where a.id = v_sale.application_id and a.created_by = (select auth.uid())) then
    return 'not_found';
  end if;
  if not exists (select 1 from public.customer_verifications v where v.application_id = v_sale.application_id and v.verified_at > now() - interval '24 hours') then
    return 'not_verified';
  end if;
  select * into v_contract from public.sale_contracts where sale_id = p_sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_customer from public.applications a join public.customers c on c.id = a.customer_id where a.id = v_sale.application_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then
    return 'name_mismatch';
  end if;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1), v_headers ->> 'x-real-ip');
  update public.sale_contracts
  set status = 'accepted', accepted_at = now(), accepted_name = left(trim(p_full_name), 180),
      accepted_ip = left(trim(v_ip), 100), accepted_user_agent = left('balcao da loja · ' || coalesce(v_headers ->> 'user-agent', ''), 400), accepted_sha256 = v_contract.body_sha256
  where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_sale.application_id, (select auth.uid()), 'contract.accepted',
    jsonb_build_object('sale_id', p_sale_id, 'version', v_contract.template_version, 'sha256', v_contract.body_sha256, 'ip', left(trim(v_ip), 100), 'channel', 'balcao'));
  return 'accepted';
end; $$;
revoke all on function public.store_counter_accept_contract(uuid, text, text) from public, anon;
grant execute on function public.store_counter_accept_contract(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 1. Quick CPF lookup before filling the form (information only; the decision stays human).
create or replace function public.store_cpf_lookup(p_cpf text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not private.valid_cpf(v_cpf) then return jsonb_build_object('error', 'invalid_cpf'); end if;
  if (select count(*) from public.audit_events where actor_id = (select auth.uid()) and event_type = 'cpf.lookup' and created_at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('error', 'too_many');
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'cpf.lookup', jsonb_build_object('cpf_end', right(v_cpf, 4)));

  with cust as (select c.id, c.store_id from public.customers c where c.cpf = v_cpf),
  sale_rows as (
    select s.* from public.sales s join public.applications a on a.id = s.application_id
    where a.customer_id in (select id from cust)
  ),
  open_items as (
    select i.* from public.installments i
    where i.sale_id in (select id from sale_rows where status = 'active') and i.status not in ('paid', 'cancelled') and i.agreement_id is null
  )
  select jsonb_build_object(
    'cpf', v_cpf,
    'known', exists (select 1 from cust),
    'customer_id', (select id from cust where store_id = v_store limit 1),
    'name', (select c.full_name from public.customers c where c.cpf = v_cpf and c.store_id = v_store limit 1),
    'active_purchases', (select count(*) from sale_rows where status = 'active'),
    'finished_purchases', (select count(*) from sale_rows s where s.status <> 'active' and s.status <> 'cancelled'),
    'open_cents', coalesce((select sum(amount_cents) from open_items), 0),
    'late_installments', (select count(*) from open_items where due_on < v_today),
    'max_days_late', coalesce((select max(v_today - due_on) from open_items where due_on < v_today), 0),
    'paid_installments', (select count(*) from public.installments i where i.sale_id in (select id from sale_rows) and i.status = 'paid'),
    'pending_applications', (select count(*) from public.applications a where a.customer_id in (select id from cust) and a.status in ('submitted', 'in_review', 'needs_information')),
    'restricted', exists (select 1 from public.cpf_restrictions r where r.cpf = v_cpf and r.removed_at is null),
    'limit_cents', (select l.limit_cents from public.cpf_credit_limits l where l.cpf = v_cpf)
  ) into v_result;
  return v_result;
end; $$;
revoke all on function public.store_cpf_lookup(text) from public, anon;
grant execute on function public.store_cpf_lookup(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Results per seller (store admin).
create or replace function public.store_team_performance(p_from date, p_to date)
returns table (user_id uuid, email text, role text, applications bigint, approved bigint, rejected bigint, sales bigint, sales_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  return query
  with apps as (
    select a.* from public.applications a
    where a.store_id = v_store and a.status <> 'draft'
      and (a.submitted_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
  )
  select m.user_id, u.email::text, m.role,
    (select count(*) from apps a where a.created_by = m.user_id),
    (select count(*) from apps a where a.created_by = m.user_id and a.status in ('approved', 'sale_completed')),
    (select count(*) from apps a where a.created_by = m.user_id and a.status = 'rejected'),
    (select count(*) from public.sales s join public.applications a on a.id = s.application_id
      where s.store_id = v_store and a.created_by = m.user_id and s.status <> 'cancelled'
        and (s.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to),
    coalesce((select sum(s.sale_amount_cents) from public.sales s join public.applications a on a.id = s.application_id
      where s.store_id = v_store and a.created_by = m.user_id and s.status <> 'cancelled'
        and (s.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to), 0)::bigint
  from public.user_memberships m join auth.users u on u.id = m.user_id
  where m.store_id = v_store and m.role in ('store_admin', 'store_staff');
end; $$;
revoke all on function public.store_team_performance(date, date) from public, anon;
grant execute on function public.store_team_performance(date, date) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 7. Receivables calendar: what the store receives per month if customers pay (net of commission).
create or replace function public.store_receivables_calendar()
returns table (month date, late boolean, cents bigint, items bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := (select private.current_store_id());
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  return query
  with items as (
    select i.due_on, private.net_payout_cents(i.sale_id, s.entry_cents + r.before_cents, s.entry_cents + r.upto_cents) as cents
    from public.installments i
    join public.sales s on s.id = i.sale_id
    cross join lateral private.installment_principal_range(i.id) r
    where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null
    union all
    select (s.created_at at time zone 'America/Sao_Paulo')::date, private.net_payout_cents(s.id, 0, s.entry_cents)
    from public.sales s where s.store_id = v_store and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
    union all
    select ai.due_on, (greatest(a.store_share_cents - coalesce((select sum(p.amount_cents) from public.store_payouts p
        join public.agreement_installments x on x.id = p.agreement_installment_id where x.agreement_id = a.id), 0), 0)
      / greatest((select count(*) from public.agreement_installments y where y.agreement_id = a.id and y.status = 'open'), 1))::bigint
    from public.agreements a join public.agreement_installments ai on ai.agreement_id = a.id
    where a.store_id = v_store and a.status = 'active' and ai.status = 'open'
  )
  select date_trunc('month', due_on)::date, due_on < v_today, sum(cents)::bigint, count(*)::bigint
  from items group by 1, 2 order by 1, 2;
end; $$;
revoke all on function public.store_receivables_calendar() from public, anon;
grant execute on function public.store_receivables_calendar() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 8. Portfolio health for a period compared with the previous one.
create or replace function public.store_portfolio_health(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_open bigint; v_overdue bigint; v_late_customers bigint;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select coalesce(sum(i.amount_cents), 0), coalesce(sum(i.amount_cents) filter (where i.due_on < v_today), 0),
    count(distinct a.customer_id) filter (where i.due_on < v_today)
  into v_open, v_overdue, v_late_customers
  from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
  where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null;

  return jsonb_build_object('days', v_days, 'open_cents', v_open, 'overdue_cents', v_overdue, 'late_customers', v_late_customers,
    'periods', (select jsonb_agg(p order by p ->> 'offset') from (
      select jsonb_build_object(
        'offset', k,
        'submitted', count(*) filter (where a.submitted_at is not null),
        'approved', count(*) filter (where a.status in ('approved', 'sale_completed')),
        'rejected', count(*) filter (where a.status = 'rejected'),
        'sales', (select count(*) from public.sales s where s.store_id = v_store and s.status <> 'cancelled'
          and s.created_at >= now() - make_interval(days => v_days * (k + 1)) and s.created_at < now() - make_interval(days => v_days * k)),
        'sales_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled'
          and s.created_at >= now() - make_interval(days => v_days * (k + 1)) and s.created_at < now() - make_interval(days => v_days * k)),
        'avg_minutes', (select round(avg(extract(epoch from (d.first_at - a2.submitted_at)) / 60)) from public.applications a2
          cross join lateral (select min(dd.created_at) as first_at from public.application_decisions dd where dd.application_id = a2.id) d
          where a2.store_id = v_store and d.first_at >= a2.submitted_at
            and a2.submitted_at >= now() - make_interval(days => v_days * (k + 1)) and a2.submitted_at < now() - make_interval(days => v_days * k))
      ) as p
      from generate_series(0, 1) as k
      left join public.applications a on a.store_id = v_store
        and a.submitted_at >= now() - make_interval(days => v_days * (k + 1)) and a.submitted_at < now() - make_interval(days => v_days * k)
      group by k
    ) q));
end; $$;
revoke all on function public.store_portfolio_health(integer) from public, anon;
grant execute on function public.store_portfolio_health(integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 9. Customers to invite for a new purchase: paying well, nothing late, no restriction.
create or replace function public.store_repurchase_candidates()
returns table (customer_id uuid, full_name text, phone text, purchases bigint, paid bigint, total bigint, open_cents bigint, last_sale_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := (select private.current_store_id());
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_all boolean := (select private.store_sees_all());
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  return query
  with per_customer as (
    select c.id, c.full_name, c.phone, c.cpf,
      count(distinct s.id) as purchases,
      count(i.id) filter (where i.status = 'paid') as paid,
      count(i.id) filter (where i.status <> 'cancelled') as total,
      coalesce(sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')), 0) as open_cents,
      count(i.id) filter (where i.status not in ('paid', 'cancelled') and i.due_on < v_today) as late,
      max(s.created_at) as last_sale_at
    from public.customers c
    join public.applications a on a.customer_id = c.id
    join public.sales s on s.application_id = a.id and s.status <> 'cancelled'
    left join public.installments i on i.sale_id = s.id
    where c.store_id = v_store and (v_all or a.created_by = (select auth.uid()))
    group by c.id
  )
  select p.id, p.full_name, p.phone, p.purchases, p.paid, p.total, p.open_cents::bigint, p.last_sale_at
  from per_customer p
  where p.late = 0 and p.total > 0 and p.paid::numeric / p.total >= 0.5
    and not exists (select 1 from public.cpf_restrictions r where r.cpf = p.cpf and r.removed_at is null)
  order by (p.paid::numeric / p.total) desc, p.last_sale_at desc
  limit 300;
end; $$;
revoke all on function public.store_repurchase_candidates() from public, anon;
grant execute on function public.store_repurchase_candidates() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 11. Cancellation / return requests (the store asks; CredMaisPay decides and cancels the sale).
create table public.sale_cancellation_requests (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null references public.sales(id),
  kind text not null check (kind in ('cancelamento', 'devolucao')),
  reason text not null check (length(trim(reason)) between 5 and 280),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 500)
);
create unique index sale_cancellation_requests_one_pending on public.sale_cancellation_requests (sale_id) where status = 'pending';
create index sale_cancellation_requests_status_idx on public.sale_cancellation_requests (status, created_at desc);
create index sale_cancellation_requests_store_idx on public.sale_cancellation_requests (store_id, created_at desc);
alter table public.sale_cancellation_requests enable row level security;
revoke all on public.sale_cancellation_requests from anon, authenticated;
grant select on public.sale_cancellation_requests to authenticated;
create policy sale_cancellation_requests_read on public.sale_cancellation_requests for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

create or replace function public.request_sale_cancellation(p_sale_id uuid, p_kind text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_sale public.sales;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and store_id = v_store;
  if not found or v_sale.status <> 'active' then raise exception 'sale not available' using errcode = '22023'; end if;
  if not (select private.store_sees_all()) and not exists (select 1 from public.applications a where a.id = v_sale.application_id and a.created_by = (select auth.uid())) then
    raise exception 'sale not available' using errcode = '42501';
  end if;
  if p_kind not in ('cancelamento', 'devolucao') or length(trim(coalesce(p_reason, ''))) not between 5 and 280 then
    raise exception 'invalid request' using errcode = '22023';
  end if;
  insert into public.sale_cancellation_requests (store_id, sale_id, kind, reason, requested_by)
  values (v_store, p_sale_id, p_kind, trim(p_reason), (select auth.uid()));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_sale.application_id, (select auth.uid()), 'sale.cancellation_requested', jsonb_build_object('sale_id', p_sale_id, 'kind', p_kind));
  perform private.notify_operators(v_store, 'sale.cancellation_requested', '/operador/cancelamentos', v_sale.application_id,
    jsonb_build_object('kind', p_kind));
end; $$;
revoke all on function public.request_sale_cancellation(uuid, text, text) from public, anon;
grant execute on function public.request_sale_cancellation(uuid, text, text) to authenticated;

create or replace function public.decide_sale_cancellation(p_id uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_request public.sale_cancellation_requests;
  v_application uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_request from public.sale_cancellation_requests where id = p_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'request not pending' using errcode = '22023'; end if;
  if p_approve then
    perform public.cancel_sale(v_request.sale_id, left((case when v_request.kind = 'devolucao' then 'Devolução' else 'Cancelamento' end) || ' pedido pela loja: ' || v_request.reason, 300));
  end if;
  update public.sale_cancellation_requests
  set status = case when p_approve then 'approved' else 'rejected' end, decided_by = (select auth.uid()), decided_at = now(),
      decision_note = nullif(left(trim(coalesce(p_note, '')), 500), '')
  where id = p_id;
  select application_id into v_application from public.sales where id = v_request.sale_id;
  perform private.notify_store(v_request.store_id, 'sale.cancellation_decided', '/loja/solicitacoes/' || v_application, v_application,
    jsonb_build_object('approved', p_approve, 'kind', v_request.kind));
end; $$;
revoke all on function public.decide_sale_cancellation(uuid, boolean, text) from public, anon;
grant execute on function public.decide_sale_cancellation(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 12. Messages between the store and the analyst inside an application.
create table public.application_messages (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id),
  store_id uuid not null references public.stores(id),
  author_id uuid not null references auth.users(id),
  author_side text not null check (author_side in ('store', 'operator')),
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index application_messages_app_idx on public.application_messages (application_id, created_at);
alter table public.application_messages enable row level security;
revoke all on public.application_messages from anon, authenticated;
grant select on public.application_messages to authenticated;
create policy application_messages_read on public.application_messages for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id()) and (
    (select private.store_sees_all())
    or exists (select 1 from public.applications a where a.id = application_messages.application_id and a.created_by = (select auth.uid()))))
);

create or replace function public.post_application_message(p_application_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_side text;
  v_body text := trim(coalesce(p_body, ''));
begin
  if length(v_body) not between 1 and 2000 then raise exception 'invalid message' using errcode = '22023'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if (select private.is_operator()) then
    v_side := 'operator';
  elsif v_app.store_id = (select private.current_store_id())
    and ((select private.store_sees_all()) or v_app.created_by = (select auth.uid())) then
    v_side := 'store';
  else
    raise exception 'access denied' using errcode = '42501';
  end if;
  if (select count(*) from public.application_messages where author_id = (select auth.uid()) and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many messages' using errcode = '54000';
  end if;
  insert into public.application_messages (application_id, store_id, author_id, author_side, body)
  values (v_app.id, v_app.store_id, (select auth.uid()), v_side, v_body);
  if v_side = 'operator' then
    perform private.notify_store(v_app.store_id, 'application.message', '/loja/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  else
    perform private.notify_operators(v_app.store_id, 'application.message', '/operador/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  end if;
end; $$;
revoke all on function public.post_application_message(uuid, text) from public, anon;
grant execute on function public.post_application_message(uuid, text) to authenticated;
