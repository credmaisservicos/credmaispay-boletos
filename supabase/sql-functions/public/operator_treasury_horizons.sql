CREATE OR REPLACE FUNCTION public.operator_treasury_horizons() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_since date:=(v_today-interval '6 months')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  return (
    with recorded as (
      select 'installment'::text kind,i.due_on,i.amount_cents,i.status,i.paid_at,i.paid_amount_cents,i.late_charges_cents
      from public.installments i join public.sales s on s.id=i.sale_id and s.store_id=i.store_id
      where s.status<>'cancelled' and i.status<>'cancelled' and i.due_on>=v_since and i.due_on<v_today and i.agreement_id is null
        and (i.written_off_at is null or (i.written_off_at at time zone 'America/Sao_Paulo')::date>i.due_on)
        and not exists(select 1 from private.asaas_installment_refunds r where r.installment_id=i.id)
      union all
      select 'agreement',i.due_on,i.amount_cents,i.status,i.paid_at,i.paid_amount_cents,i.late_charges_cents
      from public.agreement_installments i join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
      join public.sales s on s.id=a.sale_id and s.store_id=a.store_id
      where s.status<>'cancelled' and a.status<>'cancelled' and i.status<>'cancelled' and i.due_on>=v_since and i.due_on<v_today
    ), history as materialized (
      select k.kind,count(r.kind) observed_count,coalesce(sum(r.amount_cents),0) observed_cents,
        coalesce(sum(least(r.amount_cents,r.paid_amount_cents-r.late_charges_cents)) filter (
          where r.status='paid' and (r.paid_at at time zone 'America/Sao_Paulo')::date<=r.due_on),0) on_time_cents
      from (values ('installment'),('agreement')) k(kind) left join recorded r on r.kind=k.kind
        and ((r.status='paid' and r.paid_at is not null and r.paid_amount_cents>0 and r.late_charges_cents between 0 and r.paid_amount_cents)
          or (r.status<>'paid' and r.paid_at is null and r.paid_amount_cents is null)) group by k.kind
    ), upcoming as materialized (
      select i.item_kind kind,i.due_on,i.amount_cents from private.operator_portfolio_items(array(select s.id from public.stores s)) i
      where i.due_on between v_today and v_today+30
    ), commitments as materialized (
      select p.amount_cents,case when p.status='pending' and (case when p.eligible_at is null then p.approved_at+interval '24 hours' when p.approved_at is not null then greatest(p.eligible_at,p.approved_at) end)>=now()
        then (((case when p.eligible_at is null then p.approved_at+interval '24 hours' when p.approved_at is not null then greatest(p.eligible_at,p.approved_at) end)) at time zone 'America/Sao_Paulo')::date end date_reference
      from public.store_payouts p where p.status in ('awaiting_approval','pending','processing','failed')
    ), horizons as (
      select h.days,v_today+h.days through_on,
        (select coalesce(sum(amount_cents),0) from commitments c where c.date_reference<=v_today+h.days) payouts_dated_cents,
        (select coalesce(sum(amount_cents),0) from commitments c where c.date_reference is null) payouts_undated_cents,
        (select coalesce(sum(amount_cents),0) from public.operator_expenses e
          where e.status='planned' and e.competence<=date_trunc('month',(v_today+h.days)::timestamp)::date) expenses_undated_cents,
        f.scheduled_cents,f.estimated_cents
      from (values (7),(30)) h(days)
      cross join lateral (
        select sum(b.scheduled_cents) scheduled_cents,
          case when sum(b.observed_cents)>0 and count(*) filter(where b.scheduled_cents>0 and b.observed_cents=0)=0
            then round(sum(case when b.scheduled_cents=0 then 0 else b.scheduled_cents*b.on_time_cents/nullif(b.observed_cents,0) end))::bigint end estimated_cents
        from (select r.*,(select coalesce(sum(u.amount_cents),0) from upcoming u where u.kind=r.kind and u.due_on<=v_today+h.days) scheduled_cents
          from history r) b
      ) f
    ) select jsonb_build_object('as_of',v_today,'history_from',v_since,'history_to',v_today-1,
      'history',(select jsonb_agg(to_jsonb(r) order by r.kind desc) from history r),
      'horizons',(select jsonb_agg(to_jsonb(h) order by h.days) from horizons h))
  );
end;
$$;
