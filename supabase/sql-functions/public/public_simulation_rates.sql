CREATE OR REPLACE FUNCTION public.public_simulation_rates() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('monthly_bps',default_addon_rate_bps,'weekly_bps',default_weekly_rate_bps,
    'fortnightly_bps',default_fortnightly_rate_bps,'max_installments',max_installments)
  from public.platform_settings where singleton;
$$;
