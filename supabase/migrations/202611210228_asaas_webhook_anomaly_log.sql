-- Keep payload conflicts for investigation without stalling Asaas's sequential webhook queue.
create table public.asaas_webhook_anomalies (
  id uuid primary key default gen_random_uuid(),
  event_id text not null,
  recorded_event_type text not null,
  recorded_remote_id text not null,
  received_event_type text not null,
  received_remote_id text not null,
  reason text not null check (reason in ('event_id_payload_mismatch', 'transfer_amount_mismatch', 'invalid_transfer_fee', 'payment_mismatch', 'invalid_provider_fee', 'invalid_payment_date', 'payment_received_status_pending')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(event_id, received_event_type, received_remote_id, reason)
);
alter table public.asaas_webhook_anomalies enable row level security;
revoke all on public.asaas_webhook_anomalies from public, anon, authenticated;
grant select, insert on public.asaas_webhook_anomalies to service_role;
grant select on public.asaas_webhook_anomalies to authenticated;
create policy asaas_webhook_anomalies_operator_read on public.asaas_webhook_anomalies for select to authenticated
  using ((select private.is_operator()));
