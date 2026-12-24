CREATE OR REPLACE FUNCTION public.set_collection_policy(p_late_fee_bps integer, p_late_interest_monthly_bps integer, p_reminder_days_before integer, p_overdue_reminder_days integer[]) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.platform_settings; v_days integer[];
begin
  perform private.require_settings_confirmation();
  if p_late_fee_bps is null or p_late_fee_bps not between 0 and 200
    or p_late_interest_monthly_bps is null or p_late_interest_monthly_bps not between 0 and 100
    or p_reminder_days_before is null or p_reminder_days_before not between 0 and 10
    or coalesce(cardinality(p_overdue_reminder_days),0)>5
    or exists(select 1 from unnest(p_overdue_reminder_days) d where d is null or d not between 1 and 60) then
    raise exception 'invalid collection policy' using errcode='22023';
  end if;
  select * into strict v from public.platform_settings where singleton for update;
  select coalesce(array_agg(distinct d order by d),'{}') into v_days from unnest(p_overdue_reminder_days) d;
  if (v.late_fee_bps,v.late_interest_monthly_bps)=(p_late_fee_bps,p_late_interest_monthly_bps) then
    perform private.set_collection_policy(p_late_fee_bps,p_late_interest_monthly_bps,p_reminder_days_before,v_days);
    return 'approved';
  end if;
  return private.request_financial_settings('collection',null,jsonb_build_object('late_fee_bps',p_late_fee_bps,
    'late_interest_monthly_bps',p_late_interest_monthly_bps,'reminder_days_before',p_reminder_days_before,'overdue_reminder_days',v_days));
end;
$$;
