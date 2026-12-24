CREATE OR REPLACE FUNCTION public.operator_treasury_summary(p_month date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
end $$;
