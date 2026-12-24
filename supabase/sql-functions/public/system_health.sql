CREATE OR REPLACE FUNCTION public.system_health() RETURNS TABLE(check_key text, item_count bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not ((select private.is_operator()) or (select auth.role()) = 'service_role') then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  return query
  select 'payouts_failed', count(*) from public.store_payouts where status = 'failed'
  union all
  select 'payouts_stuck', count(*) from public.store_payouts where status = 'processing' and processing_started_at < now() - interval '1 hour'
  union all
  select 'payout_events_unmatched', count(*) from public.pending_payout_events where received_at < now() - interval '1 hour'
  union all
  select 'notifications_failed', count(*) from public.notification_jobs where status = 'failed'
  union all
  select 'notifications_stuck', count(*) from public.notification_jobs where status = 'sending' and updated_at < now() - interval '1 hour'
  union all
  select 'customer_notices_failed', count(*) from public.customer_notice_deliveries d join public.customer_notices n on n.id = d.notice_id
    where d.status in ('failed', 'unknown') and n.created_at > now() - interval '7 days'
  union all
  select 'customer_notices_stuck', count(*) from public.customer_notice_deliveries d join public.customer_notices n on n.id = d.notice_id
    where d.status = 'sending' and d.claimed_at < now() - interval '1 hour' and n.created_at > now() - interval '7 days'
  union all
  select 'push_due_failed', count(*) from public.push_due_reminders where status in ('failed', 'unknown') and created_at > now() - interval '7 days'
  union all
  select 'push_due_stuck', count(*) from public.push_due_reminders where status = 'sending' and claimed_at < now() - interval '1 hour' and created_at > now() - interval '7 days'
  union all
  select 'payments_review', count(*) from public.audit_events where event_type in ('payment.needs_review', 'payment.amount_mismatch') and created_at > now() - interval '7 days'
  union all
  select 'payments_unknown_charge', count(*) from private.reconciliation_items() x where x.kind = 'unknown_charge'
  union all
  select 'payments_duplicate', count(*) from private.reconciliation_items() x where x.kind = 'duplicate_payment'
  union all
  select 'stores_blocked', count(*) from public.stores s where s.active and private.store_is_blocked(s.id)
  union all
  select 'notifications_pending', count(*) from public.notification_jobs
    where status='sending' or (status='scheduled' and scheduled_on<=(now() at time zone 'America/Sao_Paulo')::date)
  union all
  select 'payouts_pending', count(*) from public.store_payouts where status in ('pending','processing')
  union all
  select 'boleto_issuance_pending', (select count(*) from private.carnet_boleto_candidates)
    + (select count(*) from private.agreement_boleto_candidates)
  union all
  select 'ai_reviews_pending', count(*) from private.ai_review_queue_candidates
  union all
  select 'statement_extractions_pending', count(*) from private.statement_extraction_queue_candidates
  union all
  select 'bureau_pending', count(*) from public.bureau_consultations
    where status='processando' and created_at<now()-interval '10 seconds'
  union all
  select 'asaas_webhooks_pending', count(*) from private.asaas_webhook_queue
  union all
  select 'monthly_reports_pending', count(*) from private.monthly_report_queue_candidates
  union all
  select 'imports_pending', count(*) from public.import_jobs
    where status='running' and queued_at is not null and parent_job_id is null
  union all
  select 'store_webhooks_pending', count(*) from private.store_webhook_deliveries d
    join private.store_webhook_endpoints e on e.id=d.endpoint_id and e.store_id=d.store_id
    where d.status in ('pending','sending') and d.expires_at>now() and e.disabled_at is null;
end; $$;
