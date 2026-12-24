CREATE OR REPLACE FUNCTION public.access_review_status(p_area text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := private.access_review_scope(p_area); v_last timestamptz;
begin
  select max(a.created_at) into v_last from public.audit_events a
  where a.event_type='security.access_reviewed' and a.store_id is not distinct from v_store;
  return jsonb_build_object('reviewed_at',v_last,'due_at',v_last+interval '90 days',
    'due',v_last is null or now()>=v_last+interval '90 days');
end;
$$;
