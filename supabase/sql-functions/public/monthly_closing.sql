CREATE OR REPLACE FUNCTION public.monthly_closing(p_month date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_from timestamptz:=date_trunc('month',p_month::timestamp) at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(date_trunc('month',p_month::timestamp)+interval '1 month') at time zone 'America/Sao_Paulo';
  v_base jsonb:=private.monthly_closing_before_asaas_refunds(p_month);
  v_adjustment record;
begin
  select coalesce(sum(x.received_cents),0) as received,coalesce(sum(x.received_count),0) as receipts,
    coalesce(sum(x.late_charges_cents),0) as late,coalesce(sum(x.refunded_cents),0) as refunded into v_adjustment
  from private.asaas_refund_closing(v_from,v_to) x;
  return v_base||jsonb_build_object(
    'installments_cents',(v_base->>'installments_cents')::bigint+v_adjustment.received,
    'installments_count',(v_base->>'installments_count')::bigint+v_adjustment.receipts,
    'late_charges_cents',(v_base->>'late_charges_cents')::bigint+v_adjustment.late,
    'asaas_refunds_cents',v_adjustment.refunded);
end;
$$;
