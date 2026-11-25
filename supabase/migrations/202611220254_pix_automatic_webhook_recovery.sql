alter table public.asaas_webhook_anomalies drop constraint if exists asaas_webhook_anomalies_reason_check;
alter table public.asaas_webhook_anomalies add constraint asaas_webhook_anomalies_reason_check check (reason in (
  'event_id_payload_mismatch', 'transfer_amount_mismatch', 'invalid_transfer_fee', 'payment_mismatch',
  'invalid_provider_fee', 'invalid_payment_date', 'payment_received_status_pending', 'pix_automatic_authorization_unmatched'
));
