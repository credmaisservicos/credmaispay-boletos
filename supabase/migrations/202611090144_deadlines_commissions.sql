create function public.operator_deadline_summary()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();v jsonb;v_today timestamptz:=date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
 if not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 select jsonb_build_object(
  'overdue',count(*) filter(where due_at<now()),
  'overdue_24h',count(*) filter(where due_at<now()-interval '24 hours'),
  'today',count(*) filter(where due_at>=now() and due_at<v_today+interval '1 day')) into v
 from public.operator_tasks where done_at is null and (created_by=v_uid or assignee_id=v_uid);
 return v;
end$$;
revoke all on function public.operator_deadline_summary() from public,anon;
grant execute on function public.operator_deadline_summary() to authenticated;

create function public.field_commission_statement(p_month date,p_page integer default 1,p_status text default '',p_agent uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_me uuid:=private.current_field_agent();v_start timestamptz;v_end timestamptz;v jsonb;
begin
 if v_me is null then raise exception 'field agent required' using errcode='42501';end if;
 if p_month is null or not isfinite(p_month) or extract(day from p_month)<>1 or p_month not between '2020-01-01' and '2099-12-01'
 or p_page is null or p_page not between 1 and 1000000 or p_status is null or p_status not in('','pending','paid','cancelled') then raise exception 'invalid statement filters' using errcode='22023';end if;
 if p_agent is not null and not private.field_can_see(p_agent) then raise exception 'agent unavailable' using errcode='42501';end if;
 v_start:=p_month::timestamp at time zone 'America/Sao_Paulo';v_end:=(p_month+interval '1 month') at time zone 'America/Sao_Paulo';
 with visible as materialized (
  select c.id,c.sale_id,c.agent_id,a.full_name agent_name,c.kind,c.base_cents,c.rate_bps,c.amount_cents,c.status,c.created_at,c.paid_at
  from public.field_commissions c join public.field_agents a on a.user_id=c.agent_id
  where private.field_can_see(c.agent_id) and (p_agent is null or c.agent_id=p_agent)
   and c.created_at>=v_start and c.created_at<v_end and (p_status='' or c.status=p_status)
 ), page as(select * from visible order by created_at desc,id desc limit 25 offset (p_page-1)*25)
 select jsonb_build_object('count',(select count(*) from visible),
  'pending_cents',(select coalesce(sum(amount_cents),0) from visible where status='pending'),
  'paid_cents',(select coalesce(sum(amount_cents),0) from visible where status='paid'),
  'cancelled_cents',(select coalesce(sum(amount_cents),0) from visible where status='cancelled'),
  'items',coalesce((select jsonb_agg(to_jsonb(p) order by created_at desc,id desc) from page p),'[]'::jsonb),
  'agents',(select coalesce(jsonb_agg(jsonb_build_object('id',a.user_id,'name',a.full_name) order by a.full_name,a.user_id),'[]'::jsonb) from public.field_agents a where private.field_can_see(a.user_id))) into v;
 return v;
end$$;
revoke all on function public.field_commission_statement(date,integer,text,uuid) from public,anon;
grant execute on function public.field_commission_statement(date,integer,text,uuid) to authenticated;

-- Read-only monthly activity. Native proposal/sale identities are counted once;
-- team snapshots and the current portfolio owner follow the existing field access rule.
create or replace function public.field_goal_results(p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_me public.field_agents; v_start timestamptz; v_end timestamptz; v_today date:=(now() at time zone 'America/Sao_Paulo')::date; v_result jsonb;
begin
 select * into v_me from public.field_agents where user_id=(select private.current_field_agent());
 if not found then raise exception 'field agent required' using errcode='42501';end if;
 if p_month is null or not isfinite(p_month) or extract(day from p_month)<>1 or p_month not between '2020-01-01' and '2099-12-01' then raise exception 'invalid month' using errcode='22023';end if;
 v_start:=p_month::timestamp at time zone 'America/Sao_Paulo';
 v_end:=(p_month+interval '1 month') at time zone 'America/Sao_Paulo';
 with visible as materialized (
  select o.* from public.field_opportunities o where private.field_module_access(o.team_id,o.owner_id)
 ), members as materialized (
  select a.user_id id,a.full_name name from public.field_agents a where a.active
  and exists(select 1 from public.user_memberships m where m.user_id=a.user_id and m.active and m.role='field_agent')
  and (a.user_id=v_me.user_id or (v_me.kind='coordinator' and a.coordinator_id=v_me.user_id))
 ), people as (
  select id seller_id,name from members
  union select o.owner_id,a.full_name from visible o join public.field_agents a on a.user_id=o.owner_id
  union select g.seller_id,a.full_name from public.field_monthly_goals g join public.field_agents a on a.user_id=g.seller_id where g.month=p_month and private.field_module_access(g.team_id,g.seller_id)
  union select e.actor_id,a.full_name from public.field_contact_events e join visible o on o.id=e.opportunity_id join public.field_agents a on a.user_id=e.actor_id
 ), apps as materialized (
  select distinct a.id,a.created_at,a.status,o.owner_id,o.id opportunity_id from public.field_opportunity_applications l
  join visible o on o.id=l.opportunity_id join public.applications a on a.id=l.application_id
 ), sales as materialized (
  select distinct s.id,s.sale_amount_cents,s.created_at,a.owner_id,a.opportunity_id from public.sales s join apps a on a.id=s.application_id
  where s.status<>'cancelled' and s.created_at>=v_start and s.created_at<v_end
 ), rows as (
  select p.seller_id,p.name,coalesce(g.visits,0) visits,coalesce(g.opportunities,0) opportunities,coalesce(g.conversions,0) conversions,
  (select count(*) from public.field_contact_events e join visible o on o.id=e.opportunity_id where e.actor_id=p.seller_id and e.kind='visit' and e.created_at>=v_start and e.created_at<v_end) actual_visits,
  (select count(*) from visible o where o.owner_id=p.seller_id and o.created_at>=v_start and o.created_at<v_end) actual_opportunities,
  (select count(distinct s.opportunity_id) from sales s where s.owner_id=p.seller_id) actual_conversions,
  (select count(*) from visible o where o.owner_id=p.seller_id and o.return_on<v_today and o.stage not in('closed','lost')) overdue,
  (select count(*) from visible o where o.owner_id=p.seller_id and o.stage not in('closed','lost') and o.created_at<now()-interval '14 days' and not exists(select 1 from public.field_contact_events e where e.opportunity_id=o.id and e.created_at>=now()-interval '14 days')) uncontacted_14d,
  (select count(*) from apps a where a.owner_id=p.seller_id and a.status<>'draft' and a.created_at>=v_start and a.created_at<v_end) proposals,
  (select count(*) from sales s where s.owner_id=p.seller_id) sales,
  (select coalesce(sum(s.sale_amount_cents),0) from sales s where s.owner_id=p.seller_id) sales_cents
  from people p left join public.field_monthly_goals g on g.seller_id=p.seller_id and g.month=p_month and g.team_id=coalesce(v_me.coordinator_id,v_me.user_id)
 ) select jsonb_build_object('month',p_month,'me',jsonb_build_object('id',v_me.user_id,'kind',v_me.kind),
 'members',coalesce((select jsonb_agg(to_jsonb(m) order by m.name,m.id) from members m),'[]'::jsonb),
 'items',coalesce((select jsonb_agg(to_jsonb(r) order by r.name,r.seller_id) from rows r),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
revoke all on function public.field_goal_results(date) from public,anon;
grant execute on function public.field_goal_results(date) to authenticated;
