CREATE OR REPLACE FUNCTION public.set_default_payment_rates(p_monthly_rate_bps integer, p_weekly_rate_bps integer, p_fortnightly_rate_bps integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_settings_confirmation();
  if p_monthly_rate_bps is null or p_monthly_rate_bps not between 0 and 10000
    or p_weekly_rate_bps is null or p_weekly_rate_bps not between 0 and 10000
    or p_fortnightly_rate_bps is null or p_fortnightly_rate_bps not between 0 and 10000 then
    raise exception 'rates must be between 0 and 100 percent' using errcode='22023';
  end if;
  return private.request_financial_settings('rates',null,jsonb_build_object('default_addon_rate_bps',p_monthly_rate_bps,
    'default_weekly_rate_bps',p_weekly_rate_bps,'default_fortnightly_rate_bps',p_fortnightly_rate_bps));
end;
$$;
