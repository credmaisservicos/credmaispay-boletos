CREATE OR REPLACE FUNCTION public.field_save_goal_targets(p_seller uuid, p_month date, p_visits integer, p_opportunities integer, p_conversions integer, p_sales_target_cents bigint, p_max_delinquency_bps integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.field_save_goal(p_seller,p_month,p_visits,p_opportunities,p_conversions);
  update public.field_monthly_goals set sales_target_cents=p_sales_target_cents,max_delinquency_bps=p_max_delinquency_bps
  where team_id=(select private.current_field_agent()) and seller_id=p_seller and month=p_month;
end;
$$;
