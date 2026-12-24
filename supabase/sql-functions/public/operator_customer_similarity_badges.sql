CREATE OR REPLACE FUNCTION public.operator_customer_similarity_badges(p_application_ids uuid[]) RETURNS TABLE(application_id uuid, group_id uuid, reason text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  if coalesce(cardinality(p_application_ids),0)>100 then raise exception 'too many records' using errcode='22023'; end if;
  return query select a.id,g.id,g.reason
  from public.applications a join private.customer_similarity_signals s on s.customer_id=a.customer_id
  join private.customer_similarity_ready_groups g on g.reason=s.reason and g.digest=s.digest and g.dismissed_at is null
  where a.id=any(p_application_ids) and a.buyer_company is null order by a.id,g.reason,g.id;
end $$;
