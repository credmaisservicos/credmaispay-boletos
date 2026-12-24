CREATE OR REPLACE FUNCTION public.field_modules_panel(p_month date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_me public.field_agents; v_end date:= (p_month+interval '1 month')::date; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 select * into v_me from public.field_agents where user_id=(select private.current_field_agent());
 if not found then raise exception 'field agent required' using errcode='42501';end if;
 if p_month is null or extract(day from p_month)<>1 or p_month not between '2020-01-01' and '2099-12-01' then raise exception 'invalid month' using errcode='22023';end if;
 return jsonb_build_object('me',jsonb_build_object('id',v_me.user_id,'kind',v_me.kind),'today',v_today,
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'name',a.full_name) order by a.full_name) from public.field_agents a join public.user_memberships m on m.user_id=a.user_id and m.active and m.role='field_agent'
 where a.active and (a.user_id=v_me.user_id or (v_me.kind='coordinator' and a.coordinator_id=v_me.user_id))),'[]'::jsonb),
 'opportunities',coalesce((select jsonb_agg(to_jsonb(q) order by q.return_on nulls last,q.created_at desc) from (
 select o.*,a.full_name owner_name,(select s.status from public.sales s where s.application_id=o.application_id) sale_status,
 coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'result',e.result,'created_at',e.created_at) order by e.created_at desc) from public.field_contact_events e where e.opportunity_id=o.id),'[]'::jsonb) contacts
 from public.field_opportunities o join public.field_agents a on a.user_id=o.owner_id where private.field_module_access(o.team_id,o.owner_id) order by o.return_on nulls last,o.created_at desc limit 200) q),'[]'::jsonb),
 'goals',coalesce((select jsonb_agg(jsonb_build_object('seller_id',a.user_id,'name',a.full_name,'visits',coalesce(g.visits,0),'opportunities',coalesce(g.opportunities,0),'conversions',coalesce(g.conversions,0),
 'actual_visits',(select count(*) from public.field_contact_events e join public.field_opportunities o on o.id=e.opportunity_id where o.team_id=coalesce(a.coordinator_id,a.user_id) and o.owner_id=a.user_id and e.actor_id=a.user_id and e.kind='visit' and (e.created_at at time zone 'America/Sao_Paulo')::date>=p_month and (e.created_at at time zone 'America/Sao_Paulo')::date<v_end),
 'actual_opportunities',(select count(*) from public.field_opportunities o where o.team_id=coalesce(a.coordinator_id,a.user_id) and o.owner_id=a.user_id and (o.created_at at time zone 'America/Sao_Paulo')::date>=p_month and (o.created_at at time zone 'America/Sao_Paulo')::date<v_end),
 'actual_conversions',(select count(*) from public.field_opportunities o join public.sales s on s.application_id=o.application_id where o.team_id=coalesce(a.coordinator_id,a.user_id) and o.owner_id=a.user_id and s.status<>'cancelled' and (s.created_at at time zone 'America/Sao_Paulo')::date>=p_month and (s.created_at at time zone 'America/Sao_Paulo')::date<v_end),
 'overdue',(select count(*) from public.field_opportunities o where o.team_id=coalesce(a.coordinator_id,a.user_id) and o.owner_id=a.user_id and o.return_on<v_today and o.stage not in('closed','lost'))
 ) order by a.full_name) from public.field_agents a left join public.field_monthly_goals g on g.team_id=coalesce(a.coordinator_id,a.user_id) and g.seller_id=a.user_id and g.month=p_month
 where a.active and (a.user_id=v_me.user_id or (v_me.kind='coordinator' and a.coordinator_id=v_me.user_id))),'[]'::jsonb));
end $$;
