create index operational_deliveries_monthly_due_idx on public.operational_deliveries(retry_after, created_at, id)
  where kind = 'monthly' and (status = 'pending' or (status = 'failed' and attempts < 5));

create function public.claim_monthly_report_batch(p_enqueue_month date, p_limit integer)
returns table (delivery_id uuid, delivery_token uuid, payload jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_enqueue_month is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('monthly-deliveries:' || p_enqueue_month, 0));
    if not exists (select 1 from public.operational_deliveries d where d.delivery_key = 'monthly:operator:' || p_enqueue_month)
      and not exists (select 1 from public.monthly_reports_sent m where m.scope = 'operator' and m.month = p_enqueue_month) then
      perform public.ensure_monthly_deliveries(p_enqueue_month);
    end if;
  end if;
  return query with candidates as (
    select d.id from public.operational_deliveries d
    where d.kind = 'monthly' and (d.status = 'pending' or (d.status = 'failed' and d.attempts < 5)) and d.retry_after <= now()
      and (d.store_id is null or exists (select 1 from public.stores s where s.id = d.store_id and s.active and s.slug not like 'loja-teste-qa-%'))
      and not exists (select 1 from public.monthly_reports_sent m where m.scope = d.scope and m.month = d.report_month)
    order by d.retry_after, d.created_at, d.id
    limit least(greatest(coalesce(p_limit, 8), 1), 12) for update of d skip locked
  ), claimed as (
    update public.operational_deliveries d set status = 'reserved', claim_token = gen_random_uuid(),
      attempts = d.attempts + 1, error_code = null, channel_outcomes = '{}'::jsonb, updated_at = now()
    from candidates c where c.id = d.id
    returning d.id, d.claim_token, d.report_month, d.store_id, d.retry_after, d.created_at
  )
  select d.id, d.claim_token, jsonb_build_object('month', d.report_month, 'store_id', d.store_id, 'store_name', s.name,
    'emails', array(select distinct u.email from public.user_memberships m join auth.users u on u.id = m.user_id
      where m.active and ((d.store_id is null and m.role = 'operator') or (m.store_id = d.store_id and m.role = 'store_admin'))
        and nullif(trim(u.email), '') is not null and u.email !~* '^qa-.*@example\.com$' order by u.email))
  from claimed d left join public.stores s on s.id = d.store_id
  order by d.retry_after, d.created_at, d.id;
end $$;

-- A NULL store aggregates the entire active network with the same measures as a single unit.
create or replace function public.store_month_summary(p_store_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := date_trunc('month', p_month::timestamp) at time zone 'America/Sao_Paulo';
  v_to timestamptz := (date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'America/Sao_Paulo';
  v_result jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with eligible as (
    select id from public.stores where id = p_store_id or (p_store_id is null and active and slug not like 'loja-teste-qa-%')
  ), proposals as (
    select count(*) as submitted, count(*) filter (where a.status in ('approved', 'sale_completed')) as approved
    from public.applications a join eligible e on e.id = a.store_id where a.submitted_at >= v_from and a.submitted_at < v_to
  ), sales as (
    select count(*) as quantity, coalesce(sum(s.sale_amount_cents), 0) as amount
    from public.sales s join eligible e on e.id = s.store_id where s.created_at >= v_from and s.created_at < v_to and s.status <> 'cancelled'
  ), payouts as (
    select coalesce(sum(p.amount_cents), 0) as amount from public.store_payouts p join eligible e on e.id = p.store_id
    where p.created_at >= v_from and p.created_at < v_to and p.status <> 'cancelled'
  ), forms as (
    select count(*) as quantity from public.pre_applications p join eligible e on e.id = p.store_id where p.created_at >= v_from and p.created_at < v_to
  )
  select jsonb_build_object('submitted', proposals.submitted, 'approved', proposals.approved, 'sales', sales.quantity,
    'sales_cents', sales.amount, 'payouts_cents', payouts.amount, 'forms', forms.quantity)
  into v_result from proposals, sales, payouts, forms;
  return v_result;
end $$;

revoke all on function public.claim_monthly_report_batch(date, integer) from public, anon, authenticated;
grant execute on function public.claim_monthly_report_batch(date, integer) to service_role;
