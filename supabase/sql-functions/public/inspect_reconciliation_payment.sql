CREATE OR REPLACE FUNCTION public.inspect_reconciliation_payment(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_event public.provider_webhook_events;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id;
  if not found or v_event.provider <> 'asaas' or v_event.outcome <> 'unknown_charge'
    or v_event.charge_id is null or v_event.amount_cents is null
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = p_id::text and r.reopened_at is null) then
    raise exception 'payment changed or not unknown' using errcode = '22023'; end if;
  return jsonb_build_object('charge_id',v_event.charge_id,'amount_cents',v_event.amount_cents);
end $$;
