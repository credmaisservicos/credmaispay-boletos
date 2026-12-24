CREATE OR REPLACE FUNCTION public.request_reconciliation_link(p_id uuid, p_kind text, p_target uuid, p_reason text, p_evidence text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_event public.provider_webhook_events; v_target jsonb; v_request uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 or length(trim(coalesce(p_evidence,''))) not between 3 and 500 then
    raise exception 'reason and evidence required' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id for update;
  if not found or v_event.provider <> 'asaas' or v_event.outcome <> 'unknown_charge' or v_event.charge_id is null
    or v_event.amount_cents is null or exists (select 1 from public.bank_charge_history h where h.charge_id = v_event.charge_id)
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = p_id::text and r.reopened_at is null) then
    raise exception 'payment changed or not unknown' using errcode = '22023'; end if;
  v_target := private.reconciliation_target(p_kind,p_target);
  if v_event.amount_cents < (v_target->>'amount_cents')::bigint then raise exception 'amount below target' using errcode = '22023'; end if;
  insert into public.reconciliation_link_requests(event_id,actor_id,target_kind,target_id,target_snapshot,reason,evidence)
  values(p_id,(select auth.uid()),p_kind,p_target,v_target,trim(p_reason),trim(p_evidence)) returning id into v_request;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values((v_target->>'store_id')::uuid,(select auth.uid()),'reconciliation.link_requested',jsonb_build_object('request_id',v_request,'event_id',p_id,'kind',p_kind,'target_id',p_target));
  return jsonb_build_object('request_id',v_request,'charge_id',v_event.charge_id,'amount_cents',v_event.amount_cents,'reference',v_target->>'reference',
    'label',v_target->>'label','customer_name',v_target->>'customer_name','store_name',v_target->>'store_name','reason',trim(p_reason),'evidence',trim(p_evidence));
end $$;
