CREATE OR REPLACE FUNCTION private.set_default_payment_rates(p_monthly_rate_bps integer, p_weekly_rate_bps integer, p_fortnightly_rate_bps integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_monthly_rate_bps is null or p_monthly_rate_bps not between 0 and 10000
    or p_weekly_rate_bps is null or p_weekly_rate_bps not between 0 and 10000
    or p_fortnightly_rate_bps is null or p_fortnightly_rate_bps not between 0 and 10000 then
    raise exception 'rates must be between 0 and 100 percent' using errcode = '22023';
  end if;
  update public.platform_settings
  set default_addon_rate_bps = p_monthly_rate_bps,
      default_weekly_rate_bps = p_weekly_rate_bps,
      default_fortnightly_rate_bps = p_fortnightly_rate_bps,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;
