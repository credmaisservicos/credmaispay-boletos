-- Pix Automático (docs/superpowers/plans/2026-11-10-antecipacao.md, lot 5): one authorization per sale. The
-- customer pays the entry with the authorization QR and consents to the recurring debits; the app creates each
-- installment charge 2 to 10 business days before its due date while the authorization is active.
create table public.pix_automatic_authorizations (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id),
  store_id uuid not null references public.stores(id),
  environment text not null check (environment in ('sandbox', 'production')),
  remote_id text not null,
  status text not null default 'created' check (status in ('created', 'active', 'refused', 'cancelled', 'expired')),
  frequency text not null check (frequency in ('WEEKLY', 'MONTHLY')),
  value_cents bigint not null check (value_cents > 0),
  customer_id text not null,
  copy_paste text check (copy_paste is null or length(copy_paste) <= 1000),
  expires_at timestamptz,
  cancellation_reason text check (cancellation_reason is null or length(cancellation_reason) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (environment, remote_id)
);
create unique index pix_automatic_one_live_per_sale on public.pix_automatic_authorizations(sale_id) where status in ('created', 'active');
alter table public.pix_automatic_authorizations enable row level security;
revoke all on public.pix_automatic_authorizations from public, anon, authenticated;
grant select on public.pix_automatic_authorizations to authenticated;
grant select, insert, update on public.pix_automatic_authorizations to service_role;
-- Operators and the store's own users see the authorization state; only the server writes.
create policy pix_automatic_read on public.pix_automatic_authorizations for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));
