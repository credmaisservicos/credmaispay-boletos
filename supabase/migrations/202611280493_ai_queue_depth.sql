-- Share the eligibility filters with the workers. Only aggregate counts reach operators.
create view private.ai_review_queue_candidates with (security_invoker = true) as
  select a.id, a.store_id, a.submitted_at
  from public.applications a
  where a.status in ('submitted', 'in_review') and a.buyer_company is null
    and not exists (select 1 from public.application_ai_reviews r where r.application_id = a.id)
    and not exists (select 1 from public.application_ai_review_claims c where c.application_id = a.id and c.expires_at > now());

create view private.statement_extraction_queue_candidates with (security_invoker = true) as
  select d.id, d.application_id, d.store_id, d.document_type, d.file_name, d.mime_type, d.file_size_bytes,
    d.object_path, d.statement_month, d.additional_statement_months, a.submitted_at, d.created_at
  from public.application_documents d
  join public.applications a on a.id = d.application_id
  left join public.application_statement_runs r on r.document_id = d.id
  where d.active and d.document_type = 'bank_statement'
    and a.status in ('submitted', 'in_review')
    and (r.document_id is null or (r.status = 'failed' and r.attempts < 3) or (r.status = 'processing' and r.attempts < 3 and r.started_at < now() - interval '10 minutes'));

revoke all on private.ai_review_queue_candidates, private.statement_extraction_queue_candidates
  from public, anon, authenticated, service_role;

create or replace function public.ai_review_queue(p_limit integer default 50)
returns table (id uuid, store_id uuid)
language sql stable security definer set search_path = '' as $$
  select q.id, q.store_id from private.ai_review_queue_candidates q
  order by q.submitted_at nulls last, q.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

create or replace function public.statement_extraction_queue(p_limit integer default 40)
returns table (id uuid, application_id uuid, store_id uuid, document_type text, file_name text, mime_type text,
  file_size_bytes bigint, object_path text, statement_month date, additional_statement_months date[])
language sql stable security definer set search_path = '' as $$
  select q.id, q.application_id, q.store_id, q.document_type, q.file_name, q.mime_type, q.file_size_bytes,
    q.object_path, q.statement_month, q.additional_statement_months
  from private.statement_extraction_queue_candidates q
  order by q.submitted_at nulls last, q.created_at, q.id
  limit least(greatest(coalesce(p_limit, 40), 1), 200);
$$;

-- The health RPC returns aggregate counts only; no customer or provider payload leaves the database.
create or replace function public.system_health()
returns table (check_key text, item_count bigint)
language plpgsql stable security definer set search_path = '' as $$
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
  select 'imports_pending', count(*) from public.import_jobs
    where status='running' and queued_at is not null and parent_job_id is null
  union all
  select 'store_webhooks_pending', count(*) from private.store_webhook_deliveries d
    join private.store_webhook_endpoints e on e.id=d.endpoint_id and e.store_id=d.store_id
    where d.status in ('pending','sending') and d.expires_at>now() and e.disabled_at is null;
end; $$;
