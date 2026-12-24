CREATE OR REPLACE FUNCTION public.pending_asaas_refund_approvals(p_events uuid[]) RETURNS TABLE(event_id uuid, id uuid, requested_by_me boolean, amount_cents bigint, reason text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select q.object_id,q.id,q.requested_by=(select auth.uid()),q.amount_cents,q.review_details->>'reason'
  from private.dual_approvals q
  where (select private.operator_can('finance')) and cardinality(p_events)<=100
    and q.action='asaas_installment_refund' and q.object_id=any(p_events)
    and q.approved_at is null and q.invalidated_at is null;
$$;
