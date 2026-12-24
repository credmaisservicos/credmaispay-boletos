CREATE OR REPLACE FUNCTION public.add_capacity_adjustment(p_application_id uuid, p_target_type text, p_target_key text, p_category text, p_monthly_cents bigint, p_reason text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid;
  v_id uuid;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if length(v_reason) not between 3 and 300 then raise exception 'motivo_invalido' using errcode = '22023'; end if;
  insert into public.application_capacity_adjustments (application_id, store_id, target_type, target_key, category, monthly_cents, reason, actor_id)
  values (p_application_id, v_store, p_target_type, left(coalesce(p_target_key, ''), 80), p_category, p_monthly_cents, v_reason, (select auth.uid()))
  returning id into v_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'capacity.adjusted',
    jsonb_build_object('adjustment_id', v_id, 'target_type', p_target_type, 'category', p_category, 'monthly_cents', p_monthly_cents));
  return v_id;
end; $$;
