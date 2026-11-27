create function public.operator_receipt_components(p_from date,p_to date,p_store_id uuid,p_segment text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from<date '0001-01-01' or p_to<p_from
    or p_to>(now() at time zone 'America/Sao_Paulo')::date or p_to-p_from>800 or (p_segment is not null and p_segment !~ '^[a-z0-9_-]{1,40}$') then
    raise exception 'invalid receipt component filters' using errcode='22023'; end if;
  v_from:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  return (
    with scoped as materialized (
      select s.id from public.stores s where (p_store_id is null or s.id=p_store_id) and (p_segment is null or s.segment=p_segment)
    ), installment_receipts as materialized (
      select i.id,i.sale_id,i.paid_at,i.paid_amount_cents,i.late_charges_cents,coalesce(i.contract_amount_cents,i.amount_cents) contractual_cents
      from public.installments i join scoped u on u.id=i.store_id where i.status='paid' and i.paid_at>=v_from and i.paid_at<v_to
      union all
      select i.id,i.sale_id,e.provider_paid_at,e.amount_cents,(r.original_settlement->>'late_charges_cents')::bigint,
        coalesce(i.contract_amount_cents,(r.original_settlement->>'amount_cents')::bigint)
      from private.asaas_installment_refunds r join public.provider_webhook_events e on e.id=r.payment_event_id
      join public.installments i on i.id=r.installment_id join scoped u on u.id=i.store_id
      where r.original_settlement is not null and e.provider_paid_at>=v_from and e.provider_paid_at<v_to
        and not (i.status='paid' and i.paid_at is not distinct from e.provider_paid_at and i.provider_charge_id is not distinct from e.charge_id)
    ), schedules as (
      select s.id from (select distinct sale_id from installment_receipts) u join public.sales s on s.id=u.sale_id
      join public.installments i on i.sale_id=s.id and i.store_id=s.store_id group by s.id,s.installment_count,s.total_installments_cents,s.sale_amount_cents,s.entry_cents
      having count(*)=s.installment_count and sum(coalesce(i.contract_amount_cents,i.amount_cents))=s.total_installments_cents
        and s.sale_amount_cents-s.entry_cents between 0 and s.total_installments_cents
    ), classified_installments as (
      select r.paid_at,r.paid_amount_cents,r.contractual_cents,
        case when r.late_charges_cents between 0 and r.paid_amount_cents then r.late_charges_cents else 0 end mora,
        case when s.id is not null and r.paid_amount_cents-r.late_charges_cents=r.contractual_cents and r.late_charges_cents>=0
          then (select p.upto_cents-p.before_cents from private.installment_principal_range(r.id) p) end principal
      from installment_receipts r left join schedules s on s.id=r.sale_id
    ), receipts as (
      select i.paid_at,i.paid_amount_cents received,coalesce(i.principal,0) principal,
        case when i.principal is not null then i.contractual_cents-i.principal else 0 end contractual,
        i.mora,case when i.principal is null then i.paid_amount_cents-i.mora else 0 end unallocated
      from classified_installments i
      union all
      select s.entry_paid_at,s.entry_cents,s.entry_cents,0,0,0 from public.sales s join scoped u on u.id=s.store_id
      where s.entry_status='paid' and s.entry_cents>0 and s.entry_paid_at>=v_from and s.entry_paid_at<v_to
      union all
      select i.paid_at,i.paid_amount_cents,0,0,m.mora,i.paid_amount_cents-m.mora
      from public.agreement_installments i join scoped u on u.id=i.store_id
      cross join lateral (select case when i.late_charges_cents between 0 and i.paid_amount_cents then i.late_charges_cents else 0 end mora) m
      where i.status='paid' and i.paid_at>=v_from and i.paid_at<v_to
    ), receipt_month as (
      select date_trunc('month',r.paid_at at time zone 'America/Sao_Paulo')::date month_start,
        sum(r.received) received_cents,sum(r.principal) principal_cents,sum(r.contractual) contract_charges_cents,
        sum(r.mora) late_charges_cents,sum(r.unallocated) unallocated_cents,count(*) filter (where r.received is null) missing_amount_count
      from receipts r group by 1
    ), refund_month as (
      select date_trunc('month',r.created_at at time zone 'America/Sao_Paulo')::date month_start,sum(r.refund_cents) refunds_cents
      from private.asaas_installment_refunds r join public.installments i on i.id=r.installment_id join scoped u on u.id=i.store_id
      where r.created_at>=v_from and r.created_at<v_to group by 1
    ), bureau_month as (
      select date_trunc('month',c.finished_at at time zone 'America/Sao_Paulo')::date month_start,sum(c.provider_cost_cents) bureau_cost_cents
      from public.bureau_consultations c left join public.applications a on a.id=c.application_id
      where c.status='concluido' and c.provider_id is not null and not c.sandbox and c.reused_from is null and c.finished_at>=v_from and c.finished_at<v_to
        and (exists(select 1 from scoped u where u.id=coalesce(c.store_id,a.store_id))
          or (p_store_id is null and p_segment is null and c.store_id is null and a.store_id is null)) group by 1
    ), months as (
      select generate_series(date_trunc('month',p_from::timestamp),date_trunc('month',p_to::timestamp),interval '1 month')::date month_start
    ) select jsonb_agg(jsonb_build_object('month',m.month_start,'received_cents',coalesce(r.received_cents,0),
      'principal_cents',coalesce(r.principal_cents,0),'contract_charges_cents',coalesce(r.contract_charges_cents,0),
      'late_charges_cents',coalesce(r.late_charges_cents,0),'unallocated_cents',coalesce(r.unallocated_cents,0),
      'missing_amount_count',coalesce(r.missing_amount_count,0),'refunds_cents',coalesce(f.refunds_cents,0),
      'bureau_cost_cents',coalesce(b.bureau_cost_cents,0)) order by m.month_start)
    from months m left join receipt_month r using(month_start) left join refund_month f using(month_start) left join bureau_month b using(month_start)
  );
end;
$$;

revoke all on function public.operator_receipt_components(date,date,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.operator_receipt_components(date,date,uuid,text) to authenticated;
notify pgrst,'reload schema';
