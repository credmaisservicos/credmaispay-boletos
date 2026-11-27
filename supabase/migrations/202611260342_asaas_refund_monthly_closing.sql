create function private.asaas_refund_closing(p_from timestamptz,p_to timestamptz)
returns table(store_id uuid,received_cents bigint,received_count bigint,late_charges_cents bigint,refunded_cents bigint)
language sql stable set search_path='' as $$
  select x.store_id,sum(x.received)::bigint,sum(x.receipts)::bigint,sum(x.late)::bigint,sum(x.refunded)::bigint
  from (
    select i.store_id,e.amount_cents as received,1 as receipts,
      (r.original_settlement->>'late_charges_cents')::bigint as late,0::bigint as refunded
    from private.asaas_installment_refunds r join public.provider_webhook_events e on e.id=r.payment_event_id
    join public.installments i on i.id=r.installment_id
    where r.original_settlement is not null and e.provider_paid_at>=p_from and e.provider_paid_at<p_to
    union all
    select i.store_id,0,0,0,r.refund_cents
    from private.asaas_installment_refunds r join public.installments i on i.id=r.installment_id
    where r.created_at>=p_from and r.created_at<p_to
  ) x group by x.store_id;
$$;
revoke all on function private.asaas_refund_closing(timestamptz,timestamptz) from public,anon,authenticated,service_role;

alter function public.monthly_closing(date) set schema private;
alter function private.monthly_closing(date) rename to monthly_closing_before_asaas_refunds;
revoke all on function private.monthly_closing_before_asaas_refunds(date) from public,anon,authenticated,service_role;
create function public.monthly_closing(p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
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

alter function public.monthly_closing_by_store(date) set schema private;
alter function private.monthly_closing_by_store(date) rename to monthly_closing_by_store_before_asaas_refunds;
revoke all on function private.monthly_closing_by_store_before_asaas_refunds(date) from public,anon,authenticated,service_role;
create function public.monthly_closing_by_store(p_month date)
returns table(store_id uuid,name text,received_cents bigint,payouts_cents bigint,commission_cents bigint,fees_cents bigint,result_cents bigint)
language plpgsql stable security definer set search_path='' as $$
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
revoke all on function public.monthly_closing(date),public.monthly_closing_by_store(date) from public,anon,authenticated,service_role;
grant execute on function public.monthly_closing(date),public.monthly_closing_by_store(date) to authenticated;
notify pgrst,'reload schema';
