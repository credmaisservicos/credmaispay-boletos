CREATE OR REPLACE FUNCTION private.set_collection_policy(p_late_fee_bps integer, p_late_interest_monthly_bps integer, p_reminder_days_before integer, p_overdue_reminder_days integer[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  update public.platform_settings
  set late_fee_bps = p_late_fee_bps,
      late_interest_monthly_bps = p_late_interest_monthly_bps,
      reminder_days_before = p_reminder_days_before,
      overdue_reminder_days = (select coalesce(array_agg(distinct d order by d), '{}') from unnest(coalesce(p_overdue_reminder_days, '{}')) d),
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;
