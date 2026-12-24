CREATE OR REPLACE FUNCTION public.credit_second_review_status(p_application_id uuid) RETURNS TABLE(decision_id uuid, threshold_cents bigint, confirmed_at timestamp with time zone, can_confirm boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;
  return query
    select r.decision_id, r.threshold_cents, r.confirmed_at,
      r.confirmed_at is null and r.first_reviewer_id <> (select auth.uid())
    from private.credit_second_review_target(p_application_id) r;
end;
$$;
