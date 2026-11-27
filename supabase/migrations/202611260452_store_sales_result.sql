alter function public.store_sales_report(date,date,boolean) rename to store_sales_report_components;
alter function public.store_sales_report_components(date,date,boolean) set schema private;
revoke all on function private.store_sales_report_components(date,date,boolean) from public,anon,authenticated,service_role;

create function public.store_sales_report(p_from date,p_to date,p_export boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_report jsonb:=private.store_sales_report_components(p_from,p_to,p_export);
  v_store uuid:=(select private.current_store_id());
  v_from timestamptz:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  v_credit bigint:=(v_report->'periods'->0->>'sales_cents')::bigint;
  v_retail bigint;
  v_commission bigint;
  v_monthly bigint;
  v_consultation bigint;
begin
  select (g->>'amount_cents')::bigint into strict v_retail from jsonb_array_elements(v_report->'groups') g
  where g->>'dimension'='segment' and g->>'channel'='retail';
  select coalesce(sum(s.commission_cents),0) into v_commission from public.sales s
  where s.store_id=v_store and s.status<>'cancelled' and s.created_at>=v_from and s.created_at<v_to;
  if (select private.store_can('mensalidade_ler')) then
    select coalesce(sum(f.amount_cents),0) into v_monthly from public.store_fees f
    where f.store_id=v_store and f.kind='monthly' and f.status in ('open','paid') and f.reference_month between p_from and p_to;
  end if;
  if (select private.store_can('consultas_ler')) or (select private.store_can('consultas_recarregar')) then
    select coalesce(sum(c.charged_cents-c.refunded_cents),0) into v_consultation from public.bureau_consultations c
    where c.store_id=v_store and c.source='store' and not c.sandbox and c.finished_at>=v_from and c.finished_at<v_to;
  end if;
  return v_report||jsonb_build_object('financial_result',jsonb_build_object('credit_cents',v_credit,'retail_cents',v_retail,
    'commission_cents',v_commission,'fee_cents',v_monthly,'consultation_cents',v_consultation,
    'result_cents',v_credit+v_retail-v_commission-v_monthly-v_consultation));
end;
$$;

revoke all on function public.store_sales_report(date,date,boolean) from public,anon,authenticated,service_role;
grant execute on function public.store_sales_report(date,date,boolean) to authenticated;
notify pgrst,'reload schema';
