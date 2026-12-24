CREATE OR REPLACE FUNCTION public.monthly_closing_by_store(p_month date) RETURNS TABLE(store_id uuid, name text, received_cents bigint, payouts_cents bigint, commission_cents bigint, fees_cents bigint, result_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_from timestamptz:=date_trunc('month',p_month::timestamp) at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(date_trunc('month',p_month::timestamp)+interval '1 month') at time zone 'America/Sao_Paulo';
begin
  if not ((select private.operator_can('finance')) or (select private.operator_can('settings'))) then
    raise exception 'operator access required' using errcode='42501';
  end if;
  return query
  with adjustments as (
    select a.store_id,a.received_cents-a.refunded_cents as net from private.asaas_refund_closing(v_from,v_to) a
  )
  select s.id,s.name,coalesce(b.received_cents,0)+coalesce(a.net,0),coalesce(b.payouts_cents,0),
    coalesce(b.commission_cents,0),coalesce(b.fees_cents,0),coalesce(b.result_cents,0)+coalesce(a.net,0)
  from private.monthly_closing_by_store_before_asaas_refunds(p_month) b full join adjustments a on a.store_id=b.store_id
  join public.stores s on s.id=coalesce(b.store_id,a.store_id)
  where s.slug not like 'loja-teste-qa-%' order by 7 desc;
end;
$$;
