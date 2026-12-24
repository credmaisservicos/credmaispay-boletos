CREATE OR REPLACE FUNCTION private.monthly_closing_before_asaas_refunds(p_month date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_from timestamptz := (date_trunc('month', p_month)::date)::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz := ((date_trunc('month', p_month) + interval '1 month')::date)::timestamp at time zone 'America/Sao_Paulo';
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if not ((select private.operator_can('finance')) or (select private.operator_can('settings'))) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'month', date_trunc('month', p_month)::date,
    'installments_cents', (select coalesce(sum(coalesce(paid_amount_cents, amount_cents)), 0) from public.installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'installments_count', (select count(*) from public.installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'late_charges_cents', (select coalesce(sum(late_charges_cents), 0) from public.installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'entries_cents', (select coalesce(sum(entry_cents), 0) from public.sales where entry_paid_at >= v_from and entry_paid_at < v_to),
    'agreements_cents', (select coalesce(sum(coalesce(paid_amount_cents, amount_cents)), 0) from public.agreement_installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'payouts_generated_cents', (select coalesce(sum(amount_cents), 0) from public.store_payouts where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'commission_cents', (select coalesce(sum(commission_cents), 0) from public.store_payouts where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'payouts_completed_cents', (select coalesce(sum(amount_cents), 0) from public.store_payouts where completed_at >= v_from and completed_at < v_to and status = 'completed'),
    'fees_cents', (select coalesce(sum(amount_cents), 0) from public.store_fees where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'sales_count', (select count(*) from public.sales where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'sales_cents', (select coalesce(sum(sale_amount_cents), 0) from public.sales where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'financed_cents', (select coalesce(sum(total_installments_cents), 0) from public.sales where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'overdue_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales s on s.id = i.sale_id
      where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on <= v_end and i.due_on < (now() at time zone 'America/Sao_Paulo')::date),
    'open_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales s on s.id = i.sale_id
      where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null)
  );
end; $$;
