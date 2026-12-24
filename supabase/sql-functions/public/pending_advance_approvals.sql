CREATE OR REPLACE FUNCTION public.pending_advance_approvals(p_payout_ids uuid[]) RETURNS TABLE(payout_id uuid, requested_by uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select q.object_id,q.requested_by from private.dual_approvals q
  join public.store_payouts p on p.id=q.object_id and p.status='awaiting_approval'
  where q.action='advance' and q.approved_at is null and q.invalidated_at is null
    and cardinality(p_payout_ids)<=100 and q.object_id=any(p_payout_ids) and (select private.operator_can('finance'));
$$;
