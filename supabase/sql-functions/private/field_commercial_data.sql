CREATE OR REPLACE FUNCTION private.field_commercial_data(p_month date, p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_owner text DEFAULT ''::text, p_notice text DEFAULT ''::text, p_until date DEFAULT NULL::date, p_agenda boolean DEFAULT false, p_focus uuid DEFAULT NULL::uuid, p_history_page integer DEFAULT 1, p_page_size integer DEFAULT 25) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_me public.field_agents; v_today date:=(now() at time zone 'America/Sao_Paulo')::date; v_end date:=(p_month+interval '1 month')::date; v_result jsonb;
begin
 select * into v_me from public.field_agents where user_id=(select private.current_field_agent());
 if not found then raise exception 'field agent required' using errcode='42501';end if;
 if p_month is null or extract(day from p_month)<>1 or p_month not between '2020-01-01' and '2099-12-01' or p_page is null or p_page not between 1 and 1000000 or p_history_page is null or p_history_page not between 1 and 1000000 or p_stage is null or p_stage not in('','new','contacted','interested','closed','lost') or p_notice is null or p_notice not in('','overdue','today','uncontacted') or p_query is null or length(p_query)>120 or p_owner is null then raise exception 'invalid filters' using errcode='22023';end if;
 with visible as materialized (
  select o.*,a.full_name owner_name,(select s.status from public.field_opportunity_applications m join public.sales s on s.application_id=m.application_id where m.opportunity_id=o.id order by s.created_at desc,s.id desc limit 1) sale_status,
  exists(select 1 from public.field_contact_events e where e.opportunity_id=o.id) has_contact from public.field_opportunities o join public.field_agents a on a.user_id=o.owner_id where private.field_module_access(o.team_id,o.owner_id)
 ), filtered as materialized (
  select * from visible o where (not p_agenda or o.stage not in('closed','lost')) and (p_stage='' or o.stage=p_stage) and (p_owner='' or o.owner_id::text=p_owner)
  and (p_query='' or position(lower(p_query) in lower(o.full_name||' '||o.phone||' '||o.interest||' '||o.owner_name))>0)
  and (p_until is null or o.return_on<=p_until)
  and (p_notice='' or (o.stage not in('closed','lost') and case p_notice when 'overdue' then o.return_on<v_today when 'today' then o.return_on=v_today when 'uncontacted' then not o.has_contact else false end))
 ), people as (
  select a.user_id seller_id,a.full_name name from public.field_agents a where a.active and exists(select 1 from public.user_memberships m where m.user_id=a.user_id and m.active and m.role='field_agent') and (a.user_id=v_me.user_id or (v_me.kind='coordinator' and a.coordinator_id=v_me.user_id))
  union select o.owner_id,o.owner_name from visible o
  union select g.seller_id,a.full_name from public.field_monthly_goals g join public.field_agents a on a.user_id=g.seller_id where g.month=p_month and private.field_module_access(g.team_id,g.seller_id)
  union select e.actor_id,a.full_name from public.field_contact_events e join visible o on o.id=e.opportunity_id join public.field_agents a on a.user_id=e.actor_id
 ), goal_rows as (
  select p.seller_id,p.name,coalesce(g.visits,0) visits,coalesce(g.opportunities,0) opportunities,coalesce(g.conversions,0) conversions,
  (select count(*) from public.field_contact_events e join visible o on o.id=e.opportunity_id where e.actor_id=p.seller_id and e.kind='visit' and (e.created_at at time zone 'America/Sao_Paulo')::date>=p_month and (e.created_at at time zone 'America/Sao_Paulo')::date<v_end) actual_visits,
  (select count(*) from visible o where o.owner_id=p.seller_id and (o.created_at at time zone 'America/Sao_Paulo')::date>=p_month and (o.created_at at time zone 'America/Sao_Paulo')::date<v_end) actual_opportunities,
  (select count(*) from visible o where o.owner_id=p.seller_id and exists(select 1 from public.field_opportunity_applications m join public.sales s on s.application_id=m.application_id where m.opportunity_id=o.id and s.status<>'cancelled' and (s.created_at at time zone 'America/Sao_Paulo')::date>=p_month and (s.created_at at time zone 'America/Sao_Paulo')::date<v_end)) actual_conversions,
  (select count(*) from visible o where o.owner_id=p.seller_id and o.return_on<v_today and o.stage not in('closed','lost')) overdue
  from people p left join public.field_monthly_goals g on g.seller_id=p.seller_id and g.month=p_month and g.team_id=coalesce(v_me.coordinator_id,v_me.user_id)
 ) select jsonb_build_object('me',jsonb_build_object('id',v_me.user_id,'kind',v_me.kind),'today',v_today,
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'name',a.full_name) order by a.full_name,a.user_id) from public.field_agents a where a.active and exists(select 1 from public.user_memberships m where m.user_id=a.user_id and m.active and m.role='field_agent') and (a.user_id=v_me.user_id or (v_me.kind='coordinator' and a.coordinator_id=v_me.user_id))),'[]'::jsonb),
 'count',(select count(*) from filtered),
 'opportunities',coalesce((select jsonb_agg(to_jsonb(q) order by q.return_on nulls last,q.created_at desc,q.id) from(select o.*,'[]'::jsonb contacts from filtered o order by o.return_on nulls last,o.created_at desc,o.id limit p_page_size offset (p_page-1)*p_page_size)q),'[]'::jsonb),
 'focused',(select to_jsonb(o)||jsonb_build_object('contacts','[]'::jsonb) from visible o where o.id=p_focus),
 'history_count',(select count(*) from public.field_contact_events e join visible o on o.id=e.opportunity_id where o.id=p_focus),
 'history',coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc,e.id desc) from(select e.id,e.kind,e.result,e.created_at from public.field_contact_events e join visible o on o.id=e.opportunity_id where o.id=p_focus order by e.created_at desc,e.id desc limit 20 offset (p_history_page-1)*20)e),'[]'::jsonb),
 'goals',coalesce((select jsonb_agg(to_jsonb(g) order by g.name,g.seller_id) from goal_rows g),'[]'::jsonb),
 'alerts',jsonb_build_object('overdue',(select count(*) from visible where stage not in('closed','lost') and return_on<v_today),'today',(select count(*) from visible where stage not in('closed','lost') and return_on=v_today),'uncontacted',(select count(*) from visible where stage not in('closed','lost') and not has_contact))) into v_result;
 return v_result;
end $$;
