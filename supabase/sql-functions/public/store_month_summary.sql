CREATE OR REPLACE FUNCTION public.store_month_summary(p_store_id uuid, p_month date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_from timestamptz := date_trunc('month', p_month::timestamp) at time zone 'America/Sao_Paulo';
  v_to timestamptz := (date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'America/Sao_Paulo';
  v_result jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with eligible as (
    select id from public.stores where id = p_store_id or (p_store_id is null and active and slug not like 'loja-teste-qa-%')
  ), proposals as (
    select count(*) as submitted, count(*) filter (where a.status in ('approved', 'sale_completed', 'expired')) as approved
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
