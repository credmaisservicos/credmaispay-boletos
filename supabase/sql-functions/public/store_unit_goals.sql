CREATE OR REPLACE FUNCTION public.store_unit_goals(p_month date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=private.store_module_access('financeiro_ler');
  v_from timestamptz;
  v_to timestamptz;
begin
  if coalesce(public.store_billing_block(v_store),true) then raise exception 'unit goals access required' using errcode='42501'; end if;
  if p_month is null or not isfinite(p_month) or p_month<date '0001-01-01' or extract(day from p_month)<>1 then
    raise exception 'invalid unit goals month' using errcode='22023'; end if;
  v_from:=p_month::timestamp at time zone 'America/Sao_Paulo';
  v_to:=(p_month+interval '1 month') at time zone 'America/Sao_Paulo';
  return jsonb_build_object('sales_cents',(select coalesce(sum(s.sale_amount_cents),0) from public.sales s
    where s.store_id=v_store and s.status<>'cancelled' and s.created_at>=v_from and s.created_at<v_to),
    'target_sales_cents',(select g.target_cents from public.store_goals g where g.store_id=v_store and g.month=p_month and g.user_id is null),
    'target_approval_bps',(select g.target_bps from private.store_unit_approval_goals g where g.store_id=v_store and g.month=p_month))
    || (select jsonb_build_object('decided',count(*),'approved',count(*) filter(where d.action='approved')) from public.application_decisions d
      where d.store_id=v_store and d.action in ('approved','rejected') and d.created_at>=v_from and d.created_at<v_to);
end;
$$;
