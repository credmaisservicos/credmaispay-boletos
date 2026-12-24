CREATE OR REPLACE FUNCTION public.inspect_reconciliation_link(p_request uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_request public.reconciliation_link_requests; v_event public.provider_webhook_events;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select * into v_request from public.reconciliation_link_requests where id = p_request and actor_id = (select auth.uid());
  if not found or v_request.completed_at is not null or v_request.expires_at <= now() then
    raise exception 'approval expired or missing' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = v_request.event_id;
  if v_event.outcome <> 'unknown_charge' then raise exception 'payment changed' using errcode = '22023'; end if;
  return jsonb_build_object('request_id',v_request.id,'charge_id',v_event.charge_id,'amount_cents',v_event.amount_cents,'reference',v_request.target_snapshot->>'reference');
end $$;
