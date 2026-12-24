CREATE OR REPLACE FUNCTION private.platform_tariff_values() RETURNS jsonb
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select jsonb_build_object('commission_rate_bps',s.commission_rate_bps,'monthly_fee_cents',s.monthly_fee_cents,
    'setup_fee_cents',s.setup_fee_cents,'trial_days',s.trial_days,'setup_block_days',s.setup_block_days)
  from public.platform_settings s where singleton for update;
$$;
