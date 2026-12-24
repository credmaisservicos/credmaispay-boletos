CREATE OR REPLACE FUNCTION public.manual_payment_approval(p_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select q.review_details from private.dual_approvals q
  where (select private.operator_can('finance')) and (select private.recent_mfa(300)) and q.id=p_id
    and q.action='manual_payment' and q.requested_by<>(select auth.uid()) and q.invalidated_at is null and q.applied_at is null
    and (q.approved_by is null or q.approved_by=(select auth.uid()));
$$;
