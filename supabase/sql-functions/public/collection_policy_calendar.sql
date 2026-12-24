CREATE OR REPLACE FUNCTION public.collection_policy_calendar() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('late_fee_bps',s.late_fee_bps,'late_interest_monthly_bps',s.late_interest_monthly_bps,'commission_rate_bps',s.commission_rate_bps,
    'overdue_reminder_days',s.overdue_reminder_days,'holidays',coalesce((select jsonb_agg(h.day order by h.day) from public.holidays h),'[]'::jsonb))
  from public.platform_settings s where s.singleton and (select auth.role()) in ('authenticated','service_role');
$$;
