CREATE OR REPLACE FUNCTION private.platform_tariff_keys() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select array['commission_rate_bps','monthly_fee_cents','setup_fee_cents','trial_days','setup_block_days'];
$$;
