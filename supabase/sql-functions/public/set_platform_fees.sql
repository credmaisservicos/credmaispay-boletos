CREATE OR REPLACE FUNCTION public.set_platform_fees(p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint, p_trial_days integer, p_setup_block_days integer, p_effective_on date DEFAULT NULL::date) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_settings_confirmation();
  if p_commission_rate_bps is null or p_commission_rate_bps not between 0 and 10000
    or p_monthly_fee_cents is null or p_monthly_fee_cents not between 0 and 10000000
    or p_setup_fee_cents is null or p_setup_fee_cents not between 0 and 10000000
    or p_trial_days is null or p_trial_days not between 0 and 365
    or p_setup_block_days is null or p_setup_block_days not between 0 and 90 then
    raise exception 'invalid fee settings' using errcode='22023';
  end if;
  return private.request_platform_tariff_release('setting:tariffs',jsonb_build_object('commission_rate_bps',p_commission_rate_bps,
    'monthly_fee_cents',p_monthly_fee_cents,'setup_fee_cents',p_setup_fee_cents,'trial_days',p_trial_days,'setup_block_days',p_setup_block_days),p_effective_on);
end;
$$;
