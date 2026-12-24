CREATE OR REPLACE FUNCTION public.operator_set_field_goal(p_team uuid, p_seller uuid, p_month date, p_visits integer, p_opportunities integer, p_conversions integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'month must be the first day' using errcode = '22023'; end if;
  if least(coalesce(p_visits, -1), coalesce(p_opportunities, -1), coalesce(p_conversions, -1)) < 0
     or greatest(p_visits, p_opportunities, p_conversions) > 100000 then
    raise exception 'invalid goal' using errcode = '22023';
  end if;
  if not exists (select 1 from public.field_agents where user_id = p_seller and coalesce(coordinator_id, user_id) = p_team) then
    raise exception 'seller not in team' using errcode = '22023';
  end if;
  insert into public.field_monthly_goals (team_id, seller_id, month, visits, opportunities, conversions)
  values (p_team, p_seller, p_month, p_visits, p_opportunities, p_conversions)
  on conflict (team_id, seller_id, month) do update set visits = excluded.visits, opportunities = excluded.opportunities,
    conversions = excluded.conversions, updated_at = now();
end$$;
