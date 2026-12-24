CREATE OR REPLACE FUNCTION public.pending_ledger_approvals(p_page integer DEFAULT 0) RETURNS TABLE(id uuid, action text, object_id uuid, store_id uuid, store_name text, amount_cents bigint, requested_at timestamp with time zone, requested_by_me boolean, review_details jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select q.id,q.action,q.object_id,q.store_id,s.name,q.amount_cents,q.requested_at,
    q.requested_by=(select auth.uid()),q.review_details||
      case when q.action='manual_payment' then jsonb_build_object('approved',q.approved_at is not null) else '{}'::jsonb end
  from private.dual_approvals q join public.stores s on s.id=q.store_id
  where (select private.operator_can('finance')) and q.invalidated_at is null and (
    (q.approved_at is null and (
      (q.action='installment_loss' and exists(select 1 from public.installments i
        where i.id=q.object_id and i.status not in ('paid','cancelled') and i.written_off_at is null))
      or (q.action='store_fee_manual' and exists(select 1 from public.store_fees f where f.id=q.object_id and f.status='open'))
    ))
    or (q.action='manual_payment' and q.applied_at is null and (q.approved_at is null or q.approved_by=(select auth.uid()))
      and exists(select 1 from public.sales v where v.id=(q.review_details->>'sale_id')::uuid and v.status='active')
      and case q.review_details->>'kind'
        when 'installment' then exists(select 1 from public.installments i where i.id=q.object_id and i.status not in ('paid','cancelled') and i.agreement_id is null)
        when 'entry' then exists(select 1 from public.sales v where v.id=q.object_id and v.entry_status='pending')
        when 'agreement_installment' then exists(select 1 from public.agreement_installments i join public.agreements a
          on a.id=i.agreement_id and a.status='active' where i.id=q.object_id and i.status='open')
        else false end)
  )
  order by q.requested_at,q.id limit 41 offset least(greatest(coalesce(p_page,0),0),100000)*40;
$$;
