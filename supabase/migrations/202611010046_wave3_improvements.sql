-- Wave 3: online form origin/visits/products/visit day, staff terms, training, store NPS, monthly
-- reports, store onboarding, customer request attachments, purchase extras, support info,
-- collection recovery, closing by store and risk concentration.

-- ---------------------------------------------------------------------------------------------
-- Online form: where it came from (material/seller), preferred visit day, page visits, products.
alter table public.pre_applications add column source text check (source is null or source ~ '^[a-z0-9_-]{1,40}$'), add column preferred_visit text check (preferred_visit is null or length(preferred_visit) <= 60);
create table public.store_page_visits (
  store_id uuid not null references public.stores(id),
  day date not null,
  source text not null default '',
  visits integer not null default 0,
  primary key (store_id, day, source)
);
alter table public.store_page_visits enable row level security;
revoke all on public.store_page_visits from anon, authenticated;
grant select on public.store_page_visits to authenticated;
create policy store_page_visits_read on public.store_page_visits for select to authenticated using ((select private.is_operator()) or store_id = (select private.current_store_id()));

create or replace function public.public_store_visit(p_slug text, p_source text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  select id into v_store from public.stores where slug = lower(p_slug) and active;
  if v_store is null then return; end if;
  insert into public.store_page_visits (store_id, day, source, visits)
  values (v_store, (now() at time zone 'America/Sao_Paulo')::date, coalesce(substring(lower(coalesce(p_source, '')) from '^[a-z0-9_-]{0,40}'), ''), 1)
  on conflict (store_id, day, source) do update set visits = public.store_page_visits.visits + 1;
end; $$;
revoke all on function public.public_store_visit(text, text) from public;
grant execute on function public.public_store_visit(text, text) to anon, authenticated;

create or replace function public.public_store_products(p_slug text)
returns table (name text, price_cents bigint, entry_cents bigint, installment_count integer, payment_frequency text)
language sql stable security definer set search_path = '' as $$
  select p.name, p.price_cents, p.entry_cents, p.installment_count, p.payment_frequency
  from public.store_products p join public.stores s on s.id = p.store_id
  where s.slug = lower(p_slug) and s.active and p.active order by p.name limit 60
$$;
revoke all on function public.public_store_products(text) from public;
grant execute on function public.public_store_products(text) to anon, authenticated;

-- The form submission keeps the source and the preferred visit day.
create or replace function public.set_pre_application_extras(p_id uuid, p_source text, p_visit text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.pre_applications set source = nullif(substring(lower(coalesce(p_source, '')) from '^[a-z0-9_-]{0,40}'), ''), preferred_visit = nullif(left(trim(coalesce(p_visit, '')), 60), '')
  where id = p_id;
end; $$;
revoke all on function public.set_pre_application_extras(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_pre_application_extras(uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Staff responsibility terms, training progress and store satisfaction (NPS).
create table public.staff_terms (
  user_id uuid not null references auth.users(id),
  store_id uuid not null references public.stores(id),
  version integer not null default 1,
  accepted_at timestamptz not null default now(),
  primary key (user_id, store_id, version)
);
create table public.store_training (
  user_id uuid not null references auth.users(id),
  store_id uuid not null references public.stores(id),
  module text not null check (module ~ '^[a-z0-9-]{2,40}$'),
  score integer check (score is null or score between 0 and 100),
  completed_at timestamptz not null default now(),
  primary key (user_id, store_id, module)
);
create table public.store_nps (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  user_id uuid not null references auth.users(id),
  score integer not null check (score between 0 and 10),
  comment text check (comment is null or length(comment) <= 1000),
  created_at timestamptz not null default now()
);
alter table public.staff_terms enable row level security;
alter table public.store_training enable row level security;
alter table public.store_nps enable row level security;
revoke all on public.staff_terms, public.store_training, public.store_nps from anon, authenticated;
grant select, insert on public.staff_terms, public.store_nps to authenticated;
grant select, insert, update on public.store_training to authenticated;
create policy staff_terms_read on public.staff_terms for select to authenticated using ((select private.is_operator()) or (store_id = (select private.current_store_id()) and (user_id = (select auth.uid()) or (select private.is_store_admin()))));
create policy staff_terms_insert on public.staff_terms for insert to authenticated with check (store_id = (select private.current_store_id()) and user_id = (select auth.uid()));
create policy store_training_read on public.store_training for select to authenticated using ((select private.is_operator()) or (store_id = (select private.current_store_id()) and (user_id = (select auth.uid()) or (select private.is_store_admin()))));
create policy store_training_insert on public.store_training for insert to authenticated with check (store_id = (select private.current_store_id()) and user_id = (select auth.uid()));
create policy store_training_update on public.store_training for update to authenticated using (store_id = (select private.current_store_id()) and user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy store_nps_read on public.store_nps for select to authenticated using ((select private.is_operator()) or (store_id = (select private.current_store_id()) and user_id = (select auth.uid())));
create policy store_nps_insert on public.store_nps for insert to authenticated with check (store_id = (select private.current_store_id()) and user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Monthly reports (stores and operators) sent once per month by the cron.
create table public.monthly_reports_sent (
  scope text not null check (scope ~ '^(store:[0-9a-f-]{36}|operator)$'),
  month date not null,
  sent_at timestamptz not null default now(),
  primary key (scope, month)
);
alter table public.monthly_reports_sent enable row level security;
revoke all on public.monthly_reports_sent from anon, authenticated;

create or replace function public.claim_monthly_report(p_scope text, p_month date)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  insert into public.monthly_reports_sent (scope, month) values (p_scope, p_month) on conflict do nothing;
  return found;
end; $$;
revoke all on function public.claim_monthly_report(text, date) from public, anon, authenticated;
grant execute on function public.claim_monthly_report(text, date) to service_role;

create or replace function public.store_month_summary(p_store_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := (date_trunc('month', p_month)::date)::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz := ((date_trunc('month', p_month) + interval '1 month')::date)::timestamp at time zone 'America/Sao_Paulo';
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'submitted', (select count(*) from public.applications where store_id = p_store_id and submitted_at >= v_from and submitted_at < v_to),
    'approved', (select count(*) from public.applications where store_id = p_store_id and submitted_at >= v_from and submitted_at < v_to and status in ('approved', 'sale_completed')),
    'sales', (select count(*) from public.sales where store_id = p_store_id and created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'sales_cents', (select coalesce(sum(sale_amount_cents), 0) from public.sales where store_id = p_store_id and created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'payouts_cents', (select coalesce(sum(amount_cents), 0) from public.store_payouts where store_id = p_store_id and created_at >= v_from and created_at < v_to),
    'forms', (select count(*) from public.pre_applications where store_id = p_store_id and created_at >= v_from and created_at < v_to)
  );
end; $$;
revoke all on function public.store_month_summary(uuid, date) from public, anon, authenticated;
grant execute on function public.store_month_summary(uuid, date) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Store onboarding checklist (operator).
create table public.store_onboarding (
  store_id uuid primary key references public.stores(id),
  items jsonb not null default '{}'::jsonb,
  notes text check (notes is null or length(notes) <= 2000),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.store_onboarding enable row level security;
revoke all on public.store_onboarding from anon, authenticated;
grant select, insert, update on public.store_onboarding to authenticated;
create policy store_onboarding_all on public.store_onboarding for all to authenticated using ((select private.is_operator())) with check ((select private.is_operator()));

-- ---------------------------------------------------------------------------------------------
-- Customer request attachments (payment proofs, documents) in a private bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-attachments', 'customer-attachments', false, 10485760, array['image/png', 'image/jpeg', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create table public.customer_request_attachments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.customer_requests(id) on delete cascade,
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  object_path text not null unique check (object_path ~ '^[0-9]{11}/[0-9a-f-]{36}\.(png|jpg|pdf)$'),
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'application/pdf')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 10485760),
  created_at timestamptz not null default now()
);
alter table public.customer_request_attachments enable row level security;
revoke all on public.customer_request_attachments from anon, authenticated;
grant select on public.customer_request_attachments to authenticated;
create policy customer_request_attachments_read on public.customer_request_attachments for select to authenticated using ((select private.is_operator()));

-- Service only: the route checked the session token; this checks the request belongs to the CPF.
create or replace function public.register_customer_attachment(p_token text, p_request_id uuid, p_object_path text, p_mime text, p_size bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf is null then return 'invalid_session'; end if;
  if not exists (select 1 from public.customer_requests where id = p_request_id and cpf = v_cpf) then return 'not_found'; end if;
  if left(p_object_path, 12) <> v_cpf || '/' then return 'invalid'; end if;
  if (select count(*) from public.customer_request_attachments where request_id = p_request_id) >= 5 then return 'too_many'; end if;
  insert into public.customer_request_attachments (request_id, cpf, object_path, mime_type, file_size_bytes) values (p_request_id, v_cpf, p_object_path, p_mime, p_size);
  return 'ok';
end; $$;
revoke all on function public.register_customer_attachment(text, uuid, text, text, bigint) from public, anon, authenticated;
grant execute on function public.register_customer_attachment(text, uuid, text, text, bigint) to service_role;

create or replace function public.customer_latest_request(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return (select id from public.customer_requests where cpf = v_cpf order by created_at desc limit 1);
end; $$;
revoke all on function public.customer_latest_request(text) from public;
grant execute on function public.customer_latest_request(text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Customer: extra data of one purchase (delivery, warranty, store contact and address).
create or replace function public.customer_purchase_extras(p_token text, p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return (select jsonb_build_object(
      'store_address', concat_ws(', ', st.address_line, st.address_number, st.neighborhood, st.city || coalesce('/' || st.state, '')),
      'store_phone', coalesce(nullif(st.whatsapp, ''), st.phone),
      'delivered_on', d.delivered_on, 'scheduled_on', d.scheduled_on, 'warranty_months', d.warranty_months, 'product_serial', d.product_serial,
      'entry_paid_at', s.entry_paid_at, 'contract_accepted_at', (select k.accepted_at from public.sale_contracts k where k.sale_id = s.id))
    from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
    join public.stores st on st.id = s.store_id left join public.sale_deliveries d on d.sale_id = s.id
    where s.id = p_sale_id and c.cpf = v_cpf);
end; $$;
revoke all on function public.customer_purchase_extras(text, uuid) from public;
grant execute on function public.customer_purchase_extras(text, uuid) to anon, authenticated;

-- Public support info (hours and contacts) for the customer app and public pages.
create or replace function public.public_support_info()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('phone', support_phone, 'email', support_email, 'hours_start', hours_start, 'hours_end', hours_end, 'hours_days', hours_days)
  from public.platform_settings where singleton
$$;
revoke all on function public.public_support_info() from public;
grant execute on function public.public_support_info() to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Operator: recovery after collection contacts, closing by store, risk concentration.
create or replace function public.collection_recovery(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 7), 365));
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return (select jsonb_build_object(
    'contacted_sales', count(distinct cc.sale_id),
    'recovered_sales', count(distinct cc.sale_id) filter (where exists (select 1 from public.installments i where i.sale_id = cc.sale_id and i.status = 'paid' and i.paid_at between cc.created_at and cc.created_at + interval '7 days')),
    'recovered_cents', coalesce((select sum(coalesce(i.paid_amount_cents, i.amount_cents)) from public.installments i where i.status = 'paid'
      and exists (select 1 from public.collection_contacts c2 where c2.sale_id = i.sale_id and c2.created_at >= v_since and i.paid_at between c2.created_at and c2.created_at + interval '7 days')), 0),
    'by_channel', coalesce((select jsonb_object_agg(channel, n) from (select channel, count(*) as n from public.collection_contacts where created_at >= v_since group by channel) x), '{}'::jsonb))
    from public.collection_contacts cc where cc.created_at >= v_since);
end; $$;
revoke all on function public.collection_recovery(integer) from public, anon;
grant execute on function public.collection_recovery(integer) to authenticated;

create or replace function public.monthly_closing_by_store(p_month date)
returns table (store_id uuid, name text, received_cents bigint, payouts_cents bigint, commission_cents bigint, fees_cents bigint, result_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_from timestamptz := (date_trunc('month', p_month)::date)::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz := ((date_trunc('month', p_month) + interval '1 month')::date)::timestamp at time zone 'America/Sao_Paulo';
begin
  if not ((select private.operator_can('finance')) or (select private.operator_can('settings'))) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with r as (
    select s.id as store_id, s.name,
      (select coalesce(sum(coalesce(i.paid_amount_cents, i.amount_cents)), 0) from public.installments i where i.store_id = s.id and i.status = 'paid' and i.paid_at >= v_from and i.paid_at < v_to)
      + (select coalesce(sum(x.entry_cents), 0) from public.sales x where x.store_id = s.id and x.entry_paid_at >= v_from and x.entry_paid_at < v_to)
      + (select coalesce(sum(coalesce(ai.paid_amount_cents, ai.amount_cents)), 0) from public.agreement_installments ai where ai.store_id = s.id and ai.status = 'paid' and ai.paid_at >= v_from and ai.paid_at < v_to) as received,
      (select coalesce(sum(p.amount_cents), 0) from public.store_payouts p where p.store_id = s.id and p.created_at >= v_from and p.created_at < v_to) as payouts,
      (select coalesce(sum(p.commission_cents), 0) from public.store_payouts p where p.store_id = s.id and p.created_at >= v_from and p.created_at < v_to) as commission,
      (select coalesce(sum(f.amount_cents), 0) from public.store_fees f where f.store_id = s.id and f.status = 'paid' and f.paid_at >= v_from and f.paid_at < v_to) as fees
    from public.stores s where s.slug not like 'loja-teste-qa-%'
  )
  select r.store_id, r.name, r.received::bigint, r.payouts::bigint, r.commission::bigint, r.fees::bigint, (r.received - r.payouts + r.fees)::bigint
  from r where r.received > 0 or r.payouts > 0 or r.fees > 0 order by 7 desc;
end; $$;
revoke all on function public.monthly_closing_by_store(date) from public, anon;
grant execute on function public.monthly_closing_by_store(date) to authenticated;

create or replace function public.risk_concentration()
returns table (store_id uuid, name text, open_cents bigint, share numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with o as (
    select s.store_id, sum(i.amount_cents) as cents from public.installments i join public.sales s on s.id = i.sale_id
    where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null group by s.store_id
  ), t as (select coalesce(sum(cents), 0) as total from o)
  select o.store_id, st.name, o.cents::bigint, case when t.total > 0 then round(o.cents::numeric / t.total, 4) else 0 end
  from o cross join t join public.stores st on st.id = o.store_id where st.slug not like 'loja-teste-qa-%' order by o.cents desc limit 20;
end; $$;
revoke all on function public.risk_concentration() from public, anon;
grant execute on function public.risk_concentration() to authenticated;
