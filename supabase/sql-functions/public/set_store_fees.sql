CREATE OR REPLACE FUNCTION public.set_store_fees(p_store_id uuid, p_commission_rate_bps integer, p_monthly_fee_cents bigint) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_setup bigint;
begin
  perform private.require_settings_confirmation();
  select setup_fee_cents into strict v_setup from public.stores where id=p_store_id for update;
  return public.set_store_fees_with_setup(p_store_id,p_commission_rate_bps,p_monthly_fee_cents,v_setup);
end;
$$;
