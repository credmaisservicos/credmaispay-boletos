CREATE OR REPLACE FUNCTION public.pending_financial_setting_approvals(p_page integer DEFAULT 0) RETURNS TABLE(id uuid, action text, store_name text, requested_at timestamp with time zone, requested_by_me boolean, review_details jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select q.id,q.action,s.name,q.requested_at,q.requested_by=(select auth.uid()),q.review_details
  from private.dual_approvals q left join public.stores s on s.id=q.store_id
  where (select private.operator_can('admin')) and q.action like 'setting:%' and q.approved_at is null and q.invalidated_at is null
  order by q.requested_at,q.id limit 41 offset least(greatest(coalesce(p_page,0),0),100000)*40;
$$;
