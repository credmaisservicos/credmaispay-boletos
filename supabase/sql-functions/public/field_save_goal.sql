CREATE OR REPLACE FUNCTION public.field_save_goal(p_seller uuid, p_month date, p_visits integer, p_opportunities integer, p_conversions integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_me uuid:=(select private.current_field_agent());
begin
 perform 1 from public.field_agents where user_id=v_me and kind='coordinator' for update;
 if not found or not exists(select 1 from public.field_agents a join public.user_memberships m on m.user_id=a.user_id and m.active and m.role='field_agent' where a.user_id=p_seller and a.active and a.kind='seller' and a.coordinator_id=v_me) then raise exception 'own active seller required' using errcode='42501';end if;
 insert into public.field_monthly_goals(team_id,seller_id,month,visits,opportunities,conversions) values(v_me,p_seller,p_month,p_visits,p_opportunities,p_conversions)
 on conflict(team_id,seller_id,month) do update set visits=excluded.visits,opportunities=excluded.opportunities,conversions=excluded.conversions,updated_at=now();
end $$;
