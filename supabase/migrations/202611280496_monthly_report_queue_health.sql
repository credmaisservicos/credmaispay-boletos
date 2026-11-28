-- Count the same persisted, eligible summaries that the worker may reserve.
create view private.monthly_report_queue_candidates with (security_invoker = true) as
  select d.id, d.retry_after, d.created_at from public.operational_deliveries d
  where d.kind = 'monthly' and (d.status = 'pending' or (d.status = 'failed' and d.attempts < 5)) and d.retry_after <= now()
    and (d.store_id is null or exists (select 1 from public.stores s where s.id = d.store_id and s.active and s.slug not like 'loja-teste-qa-%'))
    and not exists (select 1 from public.monthly_reports_sent m where m.scope = d.scope and m.month = d.report_month);

revoke all on private.monthly_report_queue_candidates from public, anon, authenticated, service_role;

create or replace function public.claim_monthly_report_batch(p_enqueue_month date,p_limit integer)
returns table (delivery_id uuid,delivery_token uuid,payload jsonb)
language plpgsql security definer set search_path='' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_enqueue_month is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('monthly-deliveries:' || p_enqueue_month,0));
    if not exists (select 1 from public.operational_deliveries d where d.delivery_key = 'monthly:operator:' || p_enqueue_month)
      and not exists (select 1 from public.monthly_reports_sent m where m.scope = 'operator' and m.month = p_enqueue_month) then
      perform public.ensure_monthly_deliveries(p_enqueue_month);
    end if;
  end if;
  return query with candidates as (
    select q.id from private.monthly_report_queue_candidates q
    order by q.retry_after,q.created_at,q.id
    limit least(greatest(coalesce(p_limit,8),1),12) for update of q skip locked
  ), claimed as (
    update public.operational_deliveries d set status = 'reserved', claim_token = gen_random_uuid(),
      attempts = d.attempts + 1, error_code = null, channel_outcomes = '{}'::jsonb, updated_at = now()
    from candidates c where c.id = d.id
    returning d.id,d.claim_token,d.report_month,d.store_id,d.retry_after,d.created_at
  )
  select d.id,d.claim_token,jsonb_build_object('month',d.report_month,'store_id',d.store_id,'store_name',s.name,
    'emails', array(select distinct u.email from public.user_memberships m join auth.users u on u.id = m.user_id
      where m.active and ((d.store_id is null and m.role = 'operator') or (m.store_id = d.store_id and m.role = 'store_admin'))
        and nullif(trim(u.email),'') is not null and u.email !~* '^qa-.*@example\.com$'
        and not exists(select 1 from private.disabled_store_notification_channels p
          where p.store_id=d.store_id and p.user_id=m.user_id and p.kind='monthly_summary' and p.channel='email')
      order by u.email))
  from claimed d left join public.stores s on s.id = d.store_id
  order by d.retry_after,d.created_at,d.id;
end $$;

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
  select 'monthly_reports_pending', count(*) from private.monthly_report_queue_candidates
  union all
  select 'imports_pending', count(*) from public.import_jobs
    where status='running' and queued_at is not null and parent_job_id is null
  union all
  select 'store_webhooks_pending', count(*) from private.store_webhook_deliveries d
    join private.store_webhook_endpoints e on e.id=d.endpoint_id and e.store_id=d.store_id
    where d.status in ('pending','sending') and d.expires_at>now() and e.disabled_at is null;
end; $$;
