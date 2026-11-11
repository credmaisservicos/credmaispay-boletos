-- Advances (one per sale, status awaiting_approval until finance approves) were left out of the operator totals:
-- the dashboard "a enviar", the treasury committed cash, the cancellation preview and the payout search filters.
-- The health check also alerts on an advance waiting for approval for more than 20 hours (the store is promised 24 h).

CREATE OR REPLACE FUNCTION public.operator_dashboard(p_since date)
 RETURNS TABLE(store_id uuid, store_name text, store_active boolean, applications bigint, approved bigint, rejected bigint, cancelled bigint, avg_review_minutes numeric, sales bigint, sold_cents bigint, received_cents bigint, credmais_share_cents bigint, open_cents bigint, overdue_cents bigint, payout_pending_cents bigint, payout_completed_cents bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_since timestamptz := (coalesce(p_since, v_today - 30)::timestamp) at time zone 'America/Sao_Paulo';
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with apps as (
    select a.store_id,
      count(*) as applications,
      count(*) filter (where a.status in ('approved', 'sale_completed')) as approved,
      count(*) filter (where a.status = 'rejected') as rejected,
      count(*) filter (where a.status = 'cancelled') as cancelled,
      avg(extract(epoch from (d.first_decision - a.submitted_at)) / 60) filter (where d.first_decision >= a.submitted_at) as avg_review_minutes
    from public.applications a
    left join lateral (
      select min(x.created_at) as first_decision from public.application_decisions x where x.application_id = a.id
    ) d on true
    where coalesce(a.submitted_at, a.created_at) >= v_since and a.status <> 'draft'
    group by a.store_id
  ), sold as (
    select s.store_id, count(*) as sales, sum(s.sale_amount_cents) as sold_cents
    from public.sales s where s.created_at >= v_since group by s.store_id
  ), received as (
    select i.store_id, sum(i.amount_cents) as installment_cents, sum(i.amount_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.installments i
    left join public.store_payouts p on p.installment_id = i.id and p.status <> 'cancelled'
    where i.status = 'paid' and i.paid_at >= v_since
    group by i.store_id
  ), entries as (
    select s.store_id, sum(s.entry_cents) as entry_cents, sum(s.entry_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.sales s
    left join public.store_payouts p on p.sale_id = s.id and p.source = 'entry' and p.status <> 'cancelled'
    where s.entry_status = 'paid' and s.entry_paid_at >= v_since
    group by s.store_id
  ), balances as (
    select i.store_id,
      sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')) as open_cents,
      sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled') and i.due_on < v_today) as overdue_cents
    from public.installments i group by i.store_id
  ), payouts as (
    select p.store_id,
      sum(p.amount_cents) filter (where p.status in ('awaiting_approval', 'pending', 'processing', 'failed')) as pending_cents,
      sum(p.amount_cents) filter (where p.status = 'completed' and p.completed_at >= v_since) as completed_cents
    from public.store_payouts p group by p.store_id
  )
  select st.id, st.name, st.active,
    coalesce(apps.applications, 0), coalesce(apps.approved, 0), coalesce(apps.rejected, 0), coalesce(apps.cancelled, 0),
    round(apps.avg_review_minutes, 1),
    coalesce(sold.sales, 0), coalesce(sold.sold_cents, 0)::bigint,
    (coalesce(received.installment_cents, 0) + coalesce(entries.entry_cents, 0))::bigint,
    (coalesce(received.share_cents, 0) + coalesce(entries.share_cents, 0))::bigint,
    coalesce(balances.open_cents, 0)::bigint, coalesce(balances.overdue_cents, 0)::bigint,
    coalesce(payouts.pending_cents, 0)::bigint, coalesce(payouts.completed_cents, 0)::bigint
  from public.stores st
  left join apps on apps.store_id = st.id
  left join sold on sold.store_id = st.id
  left join received on received.store_id = st.id
  left join entries on entries.store_id = st.id
  left join balances on balances.store_id = st.id
  left join payouts on payouts.store_id = st.id
  order by st.name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.operator_treasury_summary(p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_from timestamptz; v_to timestamptz; begin
 if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date or p_month not between '0001-01-01'::date and '9999-12-01'::date then raise exception 'invalid month' using errcode='22023'; end if;
 v_from:=p_month::timestamp at time zone 'America/Sao_Paulo';
 v_to:=(p_month+interval '1 month')::timestamp at time zone 'America/Sao_Paulo';
 return jsonb_build_object(
  'received_cents',(select coalesce(sum(gross_cents),0) from public.asaas_receipts where environment='production' and received_at>=v_from and received_at<v_to),
  'net_cents',(select coalesce(sum(net_cents),0) from public.asaas_receipts where environment='production' and received_at>=v_from and received_at<v_to),
  'receipt_fees_cents',(select coalesce(sum(fee_cents),0) from public.asaas_receipts where environment='production' and received_at>=v_from and received_at<v_to),
  'transfer_fees_cents',(select coalesce(sum(transfer_fee_cents),0) from public.asaas_operations where environment='production' and transfer_fee_recorded_at>=v_from and transfer_fee_recorded_at<v_to),
  'fees_cents',(select coalesce(sum(fee_cents),0) from public.asaas_receipts where environment='production' and received_at>=v_from and received_at<v_to)
   +(select coalesce(sum(transfer_fee_cents),0) from public.asaas_operations where environment='production' and transfer_fee_recorded_at>=v_from and transfer_fee_recorded_at<v_to),
  'committed_payouts_cents',(select coalesce(sum(amount_cents),0) from public.store_payouts where status in ('awaiting_approval','pending','processing','failed')),
  'pending_operations',(select count(*) from public.asaas_operations where environment='production' and state in ('creating','uncertain')),
  'pending_transfers',(select count(*) from public.asaas_operations where environment='production' and kind='transfer' and state in ('creating','created','uncertain')),
  'charges_cents',(select coalesce(sum(amount_cents),0) from public.asaas_operations o where environment='production' and kind='charge' and state='created' and not exists(select 1 from public.asaas_receipts r where r.operation_id=o.id)),
  'expenses_paid_cents',(select coalesce(sum(amount_cents),0) from public.operator_expenses where competence=p_month and status='paid'),
  'expenses_planned_cents',(select coalesce(sum(amount_cents),0) from public.operator_expenses where competence=p_month and status='planned')
 );
end $function$;

CREATE OR REPLACE FUNCTION public.sale_cancellation_preview(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'status', s.status,
    'open_installments', (select count(*) from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')),
    'open_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')),
    'paid_installments', (select count(*) from public.installments i where i.sale_id = s.id and i.status = 'paid'),
    'scheduled_reminders', (select count(*) from public.notification_jobs j join public.installments i on i.id = j.installment_id
      where i.sale_id = s.id and j.status = 'scheduled' and i.status not in ('paid', 'cancelled')),
    'pending_payouts', (select count(*) from public.store_payouts p where p.sale_id = s.id and p.status in ('awaiting_approval', 'pending', 'processing', 'failed')),
    'pending_payouts_cents', (select coalesce(sum(p.amount_cents), 0) from public.store_payouts p where p.sale_id = s.id and p.status in ('awaiting_approval', 'pending', 'processing', 'failed')),
    'entry_status', s.entry_status,
    'entry_cents', s.entry_cents)
  from public.sales s
  where s.id = p_sale_id
    and ((select private.is_operator()) or s.store_id = (select private.current_store_id()));
$function$;

CREATE OR REPLACE FUNCTION private.payout_search_data(p_operator boolean, p_page integer, p_query text, p_statuses text[], p_source text, p_store_id uuid, p_from date, p_to date, p_export boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
 v_store uuid;v_result jsonb;v_count bigint;v_size integer;
 v_limit integer:=case when p_operator then 20000 else 10000 end;
 v_oldest boolean:=p_operator and not p_export and p_statuses=array['pending']::text[];
 v_digits text:=regexp_replace(coalesce(p_query,''),'[^0-9]','','g');
begin
 if auth.uid() is null then raise exception 'session required' using errcode='42501';end if;
 if p_operator then
  if not coalesce(private.is_operator(),false) then raise exception 'operator access required' using errcode='42501';end if;
  v_store:=p_store_id;
 else
  v_store:=private.current_store_id();
  if v_store is null or not coalesce(private.store_can('financeiro'),false)
   or not exists(select 1 from public.stores where id=v_store and active)
   or coalesce(public.store_billing_block(v_store),true)
   or (p_store_id is not null and p_store_id<>v_store) then
   raise exception 'store financial access required' using errcode='42501';
  end if;
 end if;
 if p_operator is null or p_export is null or p_page is null or p_page not between 1 and 1000000
 or p_query is null or length(p_query)>100
 or (p_statuses is not null and (not (p_statuses<@array['awaiting_approval','pending','processing','failed','completed','cancelled']::text[]) or array_position(p_statuses,null) is not null))
 or (p_source is not null and p_source not in('entry','installment','agreement','advance'))
 or (p_from is not null and not isfinite(p_from)) or (p_to is not null and not isfinite(p_to))
 or (p_from is not null and p_to is not null and p_to<p_from) then
  raise exception 'invalid payout filters' using errcode='22023';
 end if;
 v_size:=case when p_export then v_limit when p_operator then 100 else 50 end;
 with filtered as materialized (
  select p.id,p.store_id,p.sale_id,p.source,p.installment_id,p.amount_cents,p.gross_cents,p.commission_cents,
   p.status,p.created_at,p.completed_at,p.attempts,p.last_error_code,p.provider_transfer_id,p.processing_started_at,
   a.id application_id,a.customer_id,a.protocol,c.full_name customer_name,i.installment_number,
   st.name store_name,st.payout_method
  from public.store_payouts p
  left join public.sales s on s.id=p.sale_id and s.store_id=p.store_id
  left join public.applications a on a.id=s.application_id and a.store_id=p.store_id
  left join public.customers c on c.id=a.customer_id and c.store_id=p.store_id
  left join public.installments i on i.id=p.installment_id and i.store_id=p.store_id
  left join public.stores st on st.id=p.store_id
  where (v_store is null or p.store_id=v_store)
   and (p_statuses is null or p.status=any(p_statuses)) and (p_source is null or p.source=p_source)
   and (p_from is null or p.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
   and (p_to is null or p.created_at<(p_to+1)::timestamp at time zone 'America/Sao_Paulo')
   and (p_query='' or position(lower(p_query) in lower(coalesce(c.full_name,'')))>0
    or position(lower(p_query) in lower(coalesce(a.protocol,'')))>0
    or (not p_operator and length(v_digits)>=3 and position(v_digits in coalesce(c.cpf,''))>0))
 ), totals as (
  select count(*) n,coalesce(sum(amount_cents),0) cents from filtered
 ), current_page as (
  select case when p_export then 1 else least(p_page,greatest(1,(n+v_size-1)/v_size)) end n from totals
 ), page as (
  select * from filtered order by case when v_oldest then created_at end asc,
   case when not coalesce(v_oldest,false) then created_at end desc,
   case when p_operator then id end asc,case when not p_operator then id end desc
  limit v_size offset ((select n from current_page)-1)*v_size
 ), per_customer as (
  select customer_id,coalesce(max(customer_name),'Cliente') customer_name,
   (array_agg(application_id order by application_id))[1] application_id,
   sum(amount_cents) amount_cents,count(*) payout_count
  from filtered where not p_operator group by customer_id
 ), customer_page as (
  select * from per_customer order by amount_cents desc,customer_id nulls last limit 10
 ) select jsonb_build_object('count',t.n,'amount_cents',t.cents,'page',(select n from current_page),
  'rows',coalesce((select jsonb_agg(case when p_operator then to_jsonb(p)-'customer_id'
   else to_jsonb(p)-array['customer_id','attempts','last_error_code','provider_transfer_id','processing_started_at','store_name','payout_method'] end
   order by case when v_oldest then p.created_at end asc,case when not coalesce(v_oldest,false) then p.created_at end desc,
   case when p_operator then p.id end asc,case when not p_operator then p.id end desc) from page p),'[]'::jsonb),
  'by_customer',coalesce((select jsonb_agg(to_jsonb(c)-'customer_id' order by c.amount_cents desc,c.customer_id nulls last) from customer_page c),'[]'::jsonb))
 into v_result from totals t;
 v_count:=(v_result->>'count')::bigint;
 if p_export and v_count>v_limit then raise exception 'payout export exceeds % rows; narrow filters',v_limit using errcode='54000';end if;
 return v_result;
end $function$;

CREATE OR REPLACE FUNCTION public.system_health()
 RETURNS TABLE(check_key text, item_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not ((select private.is_operator()) or (select auth.role()) = 'service_role') then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  return query
  select 'payouts_failed', count(*) from public.store_payouts where status = 'failed'
  union all
  select 'advances_waiting', count(*) from public.store_payouts where source = 'advance' and status = 'awaiting_approval' and created_at < now() - interval '20 hours'
  union all
  select 'payouts_stuck', count(*) from public.store_payouts where status = 'processing' and processing_started_at < now() - interval '1 hour'
  union all
  select 'payout_events_unmatched', count(*) from public.pending_payout_events where received_at < now() - interval '1 hour'
  union all
  select 'notifications_failed', count(*) from public.notification_jobs where status = 'failed'
  union all
  select 'notifications_stuck', count(*) from public.notification_jobs where status = 'sending' and updated_at < now() - interval '1 hour'
  union all
  select 'payments_review', count(*) from public.audit_events where event_type in ('payment.needs_review', 'payment.amount_mismatch') and created_at > now() - interval '7 days'
  union all
  select 'payments_unknown_charge', count(*) from private.reconciliation_items() x where x.kind = 'unknown_charge'
  union all
  select 'payments_duplicate', count(*) from private.reconciliation_items() x where x.kind = 'duplicate_payment'
  union all
  select 'stores_blocked', count(*) from public.stores s where s.active and private.store_is_blocked(s.id);
end;
$function$;
