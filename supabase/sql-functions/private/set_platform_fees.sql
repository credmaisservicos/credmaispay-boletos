CREATE OR REPLACE FUNCTION private.set_platform_fees(p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint, p_trial_days integer, p_setup_block_days integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_commission_rate_bps is null or p_commission_rate_bps not between 0 and 10000
    or p_monthly_fee_cents is null or p_monthly_fee_cents not between 0 and 10000000
    or p_setup_fee_cents is null or p_setup_fee_cents not between 0 and 10000000
    or p_trial_days is null or p_trial_days not between 0 and 365
    or p_setup_block_days is null or p_setup_block_days not between 0 and 90 then
    raise exception 'invalid fee settings' using errcode = '22023';
  end if;
  update public.platform_settings
  set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
      setup_fee_cents = p_setup_fee_cents, trial_days = p_trial_days, setup_block_days = p_setup_block_days,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;
