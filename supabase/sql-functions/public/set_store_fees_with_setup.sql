CREATE OR REPLACE FUNCTION public.set_store_fees_with_setup(p_store_id uuid, p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_settings_confirmation();
  if p_store_id is null or (p_commission_rate_bps is not null and p_commission_rate_bps not between 0 and 10000)
    or (p_monthly_fee_cents is not null and p_monthly_fee_cents<0)
    or (p_setup_fee_cents is not null and p_setup_fee_cents not between 0 and 10000000) then
    raise exception 'invalid store fee' using errcode='22023';
  end if;
  return private.request_financial_settings('unit_tariffs',p_store_id,jsonb_build_object('commission_rate_bps',p_commission_rate_bps,
    'monthly_fee_cents',p_monthly_fee_cents,'setup_fee_cents',p_setup_fee_cents));
end;
$$;
