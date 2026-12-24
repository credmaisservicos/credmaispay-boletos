CREATE OR REPLACE FUNCTION private.record_decision_product_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_submitted timestamptz;
begin
  if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
  select a.submitted_at into v_submitted from public.applications a where a.id=new.application_id and a.store_id=new.store_id
    and a.status in ('submitted','in_review');
  if not found then return null; end if;
  perform private.insert_credit_product_event('analysis.decided','operador',new.store_id,
    case when new.operator_id is null then 'system' else 'operator' end,
    jsonb_strip_nulls(jsonb_build_object('outcome',new.action,'duration_minutes',private.product_event_duration(v_submitted,new.created_at))));
  return null;
end;
$$;
