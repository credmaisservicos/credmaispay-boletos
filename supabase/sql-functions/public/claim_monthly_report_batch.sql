CREATE OR REPLACE FUNCTION public.claim_monthly_report_batch(p_enqueue_month date, p_limit integer) RETURNS TABLE(delivery_id uuid, delivery_token uuid, payload jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
end $_$;
