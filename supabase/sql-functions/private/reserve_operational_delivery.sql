CREATE OR REPLACE FUNCTION private.reserve_operational_delivery(p_kind text, p_key text, p_reference uuid, p_store uuid, p_scope text DEFAULT NULL::text, p_month date DEFAULT NULL::date, p_cycle integer DEFAULT 1) RETURNS public.operational_deliveries
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.operational_deliveries;
begin
  insert into public.operational_deliveries(kind, delivery_key, reference_id, store_id, scope, report_month, cycle)
    values(p_kind, p_key, p_reference, p_store, p_scope, p_month, p_cycle)
    on conflict (delivery_key) do nothing returning * into v;
  if found then return v; end if;
  select * into v from public.operational_deliveries where delivery_key = p_key for update;
  if v.status = 'pending' or (v.status = 'failed' and v.attempts < 5 and v.retry_after <= now()) then
    update public.operational_deliveries set status = 'reserved', claim_token = gen_random_uuid(),
      attempts = attempts + 1, error_code = null, channel_outcomes = '{}'::jsonb, updated_at = now()
      where id = v.id returning * into v;
    return v;
  end if;
  return null;
end; $$;
