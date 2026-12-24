CREATE OR REPLACE FUNCTION public.platform_tariff_schedule() RETURNS TABLE(effective_on date, blocked_reason text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select r.effective_on,r.blocked_reason
  from private.platform_tariff_releases r join private.dual_approvals q on q.id=r.approval_id
  where (select private.operator_can('admin')) and r.applied_at is null
  order by (r.blocked_at is null) desc,q.approved_at desc limit 1;
$$;
