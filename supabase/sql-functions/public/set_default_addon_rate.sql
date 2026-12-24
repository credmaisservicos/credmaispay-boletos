CREATE OR REPLACE FUNCTION public.set_default_addon_rate(p_rate_bps integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.platform_settings;
begin
  perform private.require_settings_confirmation();
  select * into strict v from public.platform_settings where singleton for update;
  return public.set_default_payment_rates(p_rate_bps,v.default_weekly_rate_bps,v.default_fortnightly_rate_bps);
end;
$$;
