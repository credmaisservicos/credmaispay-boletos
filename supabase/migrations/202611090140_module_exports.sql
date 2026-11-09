-- Shared query: fixed UI page size and one bounded export read.
create function private.store_quotations_data(p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,p_until date default null,p_page_size integer default 20)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access();v_result jsonb;
begin
 with filtered as materialized (
 select q.*,c.full_name customer_name,coalesce(i.stage='cancelled',false) cancelled_interest
 from public.store_quotations q join public.customers c on c.id=q.customer_id and c.store_id=q.store_id
 left join public.customer_purchase_interests i on i.id=q.interest_id
 where q.store_id=v_store and (private.store_sees_all() or q.created_by=(select auth.uid()))
 and (coalesce(p_stage,'')='' or q.stage=p_stage)
 and (p_from is null or q.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or q.created_at<(p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or q.description ilike '%'||left(p_query,80)||'%' or c.full_name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*p_page_size limit p_page_size)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
revoke all on function private.store_quotations_data(integer,text,text,date,date,integer) from public,anon,authenticated;
create or replace function public.store_quotations_page(p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,p_until date default null)
returns jsonb language sql stable security definer set search_path='' as $$select private.store_quotations_data(p_page,p_query,p_stage,p_from,p_until,20);$$;
create function public.store_quotations_export(p_query text default '',p_stage text default '',p_from date default null,p_until date default null)
returns jsonb language sql stable security definer set search_path='' as $$select private.store_quotations_data(1,p_query,p_stage,p_from,p_until,5001);$$;
revoke all on function public.store_quotations_export(text,text,date,date) from public,anon;
grant execute on function public.store_quotations_export(text,text,date,date) to authenticated;

-- Shared query: fixed UI page size and one bounded export read.
create function private.store_interests_data(p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,p_until date default null,p_id uuid default null,p_page_size integer default 20)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access(); v_result jsonb;
begin
 with filtered as materialized (
 select i.id,i.store_id,i.contact_name,i.contact_phone,i.contact_shared_at,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at,
 c.id customer_id,coalesce(c.full_name,'Cliente ainda sem cadastro nesta loja') customer_name
 from public.customer_purchase_interests i
 left join lateral (select c.id,c.full_name from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null and (private.store_sees_all() or private.crm_can_customer(c.id)) order by c.id limit 1)c on true
 where i.store_id=v_store and (private.store_sees_all() or c.id is not null)
 and (p_id is null or i.id=p_id) and (coalesce(p_stage,'')='' or i.stage=p_stage)
 and (p_from is null or i.created_at >= p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or i.created_at < (p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or i.description ilike '%'||left(p_query,80)||'%' or i.contact_name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*p_page_size limit p_page_size)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
revoke all on function private.store_interests_data(integer,text,text,date,date,uuid,integer) from public,anon,authenticated;
create or replace function public.store_interests_page(p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,p_until date default null,p_id uuid default null)
returns jsonb language sql stable security definer set search_path='' as $$select private.store_interests_data(p_page,p_query,p_stage,p_from,p_until,p_id,20);$$;
create function public.store_interests_export(p_query text default '',p_stage text default '',p_from date default null,p_until date default null)
returns jsonb language sql stable security definer set search_path='' as $$select private.store_interests_data(1,p_query,p_stage,p_from,p_until,null,5001);$$;
revoke all on function public.store_interests_export(text,text,date,date) from public,anon;
grant execute on function public.store_interests_export(text,text,date,date) to authenticated;

-- Shared query: fixed UI page size and one bounded export read.
create function private.field_commercial_data(p_month date,p_page integer default 1,p_query text default '',p_stage text default '',p_owner text default '',p_notice text default '',p_until date default null,p_agenda boolean default false,p_focus uuid default null,p_history_page integer default 1,p_page_size integer default 25)
returns jsonb language plpgsql stable security definer set search_path='' as $$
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
revoke all on function private.field_commercial_data(date,integer,text,text,text,text,date,boolean,uuid,integer,integer) from public,anon,authenticated;
create or replace function public.field_commercial_page(p_month date,p_page integer default 1,p_query text default '',p_stage text default '',p_owner text default '',p_notice text default '',p_until date default null,p_agenda boolean default false,p_focus uuid default null,p_history_page integer default 1)
returns jsonb language sql stable security definer set search_path='' as $$select private.field_commercial_data(p_month,p_page,p_query,p_stage,p_owner,p_notice,p_until,p_agenda,p_focus,p_history_page,25);$$;
create function public.field_commercial_export(p_month date,p_query text default '',p_stage text default '',p_owner text default '',p_notice text default '',p_until date default null)
returns jsonb language sql stable security definer set search_path='' as $$select private.field_commercial_data(p_month,1,p_query,p_stage,p_owner,p_notice,p_until,false,null,1,5001);$$;
revoke all on function public.field_commercial_export(date,text,text,text,text,date) from public,anon;
grant execute on function public.field_commercial_export(date,text,text,text,text,date) to authenticated;

-- Shared query: fixed UI page size and one bounded export read.
create function private.store_agenda_data(p_page integer default 1,p_query text default '',p_kind text default '',p_period text default 'open',p_page_size integer default 25)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_store uuid:=private.store_modules_access();
 v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
 v_all boolean:=(select private.store_sees_all());
 v_actor uuid:=(select auth.uid());
 v_result jsonb;
begin
 if p_page is null or p_page not between 1 and 1000000 or p_query is null or length(p_query)>80
 or p_kind is null or p_kind not in('','quotation_contact','quotation_expiry','interest','aftersale')
 or p_period is null or p_period not in('open','overdue','today','upcoming','undated') then
  raise exception 'invalid agenda filters' using errcode='22023';
 end if;
 with quotes as materialized (
  select q.*,c.full_name customer_name from public.store_quotations q
  join public.customers c on c.id=q.customer_id and c.store_id=v_store
  where q.store_id=v_store and q.stage in('open','sent')
  and (v_all or q.created_by=v_actor) and private.crm_can_customer(q.customer_id)
 ), latest_aftersales as materialized (
  -- A sale has one operational timeline; later native events supersede earlier events.
  select distinct on(e.sale_id) e.*,c.full_name customer_name,a.sale_description
  from public.store_aftersale_events e
  join public.sales s on s.id=e.sale_id and s.store_id=v_store
  join public.applications a on a.id=s.application_id and a.store_id=v_store
  join public.customers c on c.id=a.customer_id and c.store_id=v_store
  where e.store_id=v_store and private.crm_can_application(a.id)
  order by e.sale_id,e.created_at desc,e.id desc
 ), items as (
  select 'quotation_contact:'||q.id id,'quotation_contact' kind,q.id source_id,q.customer_name,
   q.description title,q.next_contact_on due_on,q.stage status,null::uuid sale_id,q.customer_id
  from quotes q where q.next_contact_on is not null
  union all
  select 'quotation_expiry:'||q.id,'quotation_expiry',q.id,q.customer_name,q.description,q.valid_until,q.stage,null::uuid,q.customer_id from quotes q
  union all
  select 'interest:'||i.id,'interest',i.id,coalesce(c.full_name,i.contact_name),i.description,null::date,i.stage,null::uuid,c.id
  from public.customer_purchase_interests i
  left join lateral (
   select c.id,c.full_name from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null
   and private.crm_can_customer(c.id) order by c.id limit 1
  )c on true
  where i.store_id=v_store and i.stage='saved' and (v_all or c.full_name is not null)
  union all
  select 'aftersale:'||e.id,'aftersale',e.id,e.customer_name,coalesce(e.sale_description,'Pós-venda'),e.scheduled_on,coalesce(u.status,e.kind),e.sale_id,null::uuid
  from latest_aftersales e
  -- Follow-up completion is native too; expose only its current status, never operator notes.
  left join lateral (
   select f.status from public.case_followup_updates f where f.event_id=e.id
   order by f.created_at desc,f.id desc limit 1
  )u on true
  where coalesce(u.status,e.kind) in('delivery_scheduled','exchange_requested','return_requested','in_review')
 ), filtered as materialized (
  select * from items i where (p_kind='' or i.kind=p_kind)
  and (p_query='' or position(lower(p_query) in lower(i.customer_name||' '||i.title))>0)
  and case p_period when 'open' then true when 'overdue' then i.due_on<v_today
   when 'today' then i.due_on=v_today when 'upcoming' then i.due_on>v_today when 'undated' then i.due_on is null else false end
 ), page as (
  select * from filtered order by due_on nulls last,kind,id limit p_page_size offset (p_page-1)*p_page_size
 ) select jsonb_build_object('count',(select count(*) from filtered),'today',v_today,
  'items',coalesce((select jsonb_agg(to_jsonb(p) order by p.due_on nulls last,p.kind,p.id) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
revoke all on function private.store_agenda_data(integer,text,text,text,integer) from public,anon,authenticated;
create or replace function public.store_agenda_page(p_page integer default 1,p_query text default '',p_kind text default '',p_period text default 'open')
returns jsonb language sql stable security definer set search_path='' as $$select private.store_agenda_data(p_page,p_query,p_kind,p_period,25);$$;
create function public.store_agenda_export(p_query text default '',p_kind text default '',p_period text default 'open')
returns jsonb language sql stable security definer set search_path='' as $$select private.store_agenda_data(1,p_query,p_kind,p_period,5001);$$;
revoke all on function public.store_agenda_export(text,text,text) from public,anon;
grant execute on function public.store_agenda_export(text,text,text) to authenticated;

-- One read snapshot, same authorized sources as the screens, no privileged client.
create function public.module_export(p_module text,p_filters jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 f jsonb:=coalesce(p_filters,'{}'::jsonb);v_store uuid;v_month date;v_from date;v_until date;
 v_query text;v_stage text;v_result jsonb;v_page jsonb;v_rows jsonb:='[]'::jsonb;v_count integer;v_key text;v_funnel jsonb;
begin
 if jsonb_typeof(f)<>'object' or p_module is null or p_module not in ('operador_custos','operador_prospeccao','operador_funil','loja_orcamentos','loja_interesses','loja_pos-venda','loja_agenda','loja_funil','rua_oportunidades','rua_metas') then raise exception 'invalid export module' using errcode='22023';end if;
 if auth.uid() is null then raise exception 'session required' using errcode='42501';end if;
 if p_module like 'operador_%' then
  if not coalesce(private.operator_can(case when p_module='operador_prospeccao' then 'admin' else 'finance' end),false) then raise exception 'operator permission required' using errcode='42501';end if;
 elsif p_module like 'loja_%' then
  v_store:=private.current_store_id();
  if v_store is null or not coalesce(private.store_can('vender'),false) or not exists(select 1 from public.stores where id=v_store and active) or public.store_billing_block(v_store) then raise exception 'store selling access required' using errcode='42501';end if;
 else
  if private.current_field_agent() is null then raise exception 'field access required' using errcode='42501';end if;
 end if;
 v_month:=coalesce(nullif(f->>'month','')::date,date_trunc('month',now() at time zone 'America/Sao_Paulo')::date);
 v_from:=nullif(f->>'from','')::date;v_until:=nullif(f->>'until','')::date;
 if not isfinite(v_month) or extract(day from v_month)<>1 or (v_from is not null and not isfinite(v_from)) or (v_until is not null and not isfinite(v_until)) or (v_from is not null and v_until is not null and v_until<v_from) then raise exception 'invalid export period' using errcode='22023';end if;
 v_query:=coalesce(f->>'query','');v_stage:=coalesce(f->>'stage','');
 if p_module='operador_custos' then
  with filtered as materialized (
   select e.id,e.competence,e.category,e.description,e.amount_cents::text amount_cents,e.status,e.created_at from public.operator_expenses e
   where e.competence=v_month and (v_query='' or e.description ilike '%'||left(v_query,80)||'%') and (v_stage='' or e.status=v_stage) and (coalesce(f->>'category','')='' or e.category=f->>'category')
  ) select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(q) order by created_at desc,id desc) from(select * from filtered order by created_at desc,id desc limit 5001)q),'[]'::jsonb)) into v_result;
 elsif p_module='operador_prospeccao' then
  with filtered as materialized (
   select p.id,p.name,p.contact,p.owner_id,p.stage,p.next_contact_on,p.created_at from public.operator_prospects p
   where (v_query='' or p.name ilike '%'||left(v_query,80)||'%') and (v_stage='' or p.stage=v_stage)
    and (v_stage<>'' or coalesce(f->>'closed','')='' or (f->>'closed'='closed' and p.stage in('closed','lost')) or (f->>'closed'='open' and p.stage not in('closed','lost')))
    and (nullif(f->>'owner','') is null or p.owner_id=(f->>'owner')::uuid) and (v_from is null or p.next_contact_on>=v_from) and (v_until is null or p.next_contact_on<=v_until)
  ) select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(q) order by next_contact_on nulls last,created_at desc,id desc) from(select * from filtered order by next_contact_on nulls last,created_at desc,id desc limit 5001)q),'[]'::jsonb)) into v_result;
 elsif p_module='loja_pos-venda' then
  with filtered as materialized (
   select s.id,a.protocol,a.sale_description description,s.sale_amount_cents::text sale_amount_cents,s.status,s.created_at,e.kind aftersale_kind,e.scheduled_on
   from public.sales s join public.applications a on a.id=s.application_id
   left join lateral(select kind,scheduled_on from public.store_aftersale_events where store_id=v_store and sale_id=s.id order by created_at desc,id desc limit 1)e on true
   where s.store_id=v_store and (v_query='' or a.sale_description ilike '%'||left(v_query,80)||'%') and (v_stage='' or s.status=v_stage)
   and (v_from is null or s.created_at>=v_from::timestamp at time zone 'America/Sao_Paulo') and (v_until is null or s.created_at<(v_until+1)::timestamp at time zone 'America/Sao_Paulo')
  ) select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(q) order by created_at desc,id desc) from(select * from filtered order by created_at desc,id desc limit 5001)q),'[]'::jsonb)) into v_result;
 elsif p_module in('operador_funil','loja_funil') then
  if p_module='loja_funil' and nullif(f->>'store','') is not null and (f->>'store')::uuid<>v_store then raise exception 'foreign store filter' using errcode='42501';end if;
  v_funnel:=public.commercial_funnel(v_from,v_until,case when p_module='loja_funil' then v_store else nullif(f->>'store','')::uuid end,nullif(f->>'seller','')::uuid);
  foreach v_key in array array['interests','quotes','proposals','approved','sales'] loop
   v_rows:=v_rows||jsonb_build_array(jsonb_build_object('section','Atividade no período (entidades distintas)','metric',v_key,'value',v_funnel->>v_key,'base',null,'sales_cents',case when v_key='sales' then v_funnel->>'sales_cents' else null end,'from',v_from,'until',v_until));
   v_rows:=v_rows||jsonb_build_array(jsonb_build_object('section','Evolução dos interesses criados no período','metric',v_key,'value',v_funnel->'cohort'->>v_key,'base',v_funnel->'cohort'->>'interests','sales_cents',null,'from',v_from,'until',v_until));
  end loop;
  return jsonb_build_object('rows',v_rows,'count',jsonb_array_length(v_rows));
 elsif p_module='rua_metas' then
  v_page:=public.field_goal_results(v_month);
  select coalesce(jsonb_agg(x||jsonb_build_object('month',v_month,'sales_cents',x->>'sales_cents')),'[]'::jsonb) into v_rows from jsonb_array_elements(v_page->'items')x;
  v_result:=jsonb_build_object('rows',v_rows,'count',jsonb_array_length(v_rows));
 else
  case p_module
   when 'loja_orcamentos' then v_page:=public.store_quotations_export(v_query,v_stage,v_from,v_until);
   when 'loja_interesses' then v_page:=public.store_interests_export(v_query,v_stage,v_from,v_until);
   when 'loja_agenda' then v_page:=public.store_agenda_export(v_query,coalesce(f->>'kind',''),coalesce(f->>'period','open'));
   when 'rua_oportunidades' then v_page:=public.field_commercial_export(v_month,v_query,v_stage,coalesce(f->>'owner',''),coalesce(f->>'notice',''),v_until);
   else raise exception 'invalid module' using errcode='22023';
  end case;
  v_count:=coalesce((v_page->>'total')::integer,(v_page->>'count')::integer);
  if v_count is null then raise exception 'export source unavailable' using errcode='22023';end if;
  if v_count>5000 then raise exception 'export exceeds 5000 rows' using errcode='54000';end if;
  if p_module='loja_interesses' then
   select jsonb_set(v_page,'{items}',coalesce(jsonb_agg(case when x->>'contact_shared_at' is null then x||jsonb_build_object('contact_name',null,'contact_phone',null) else x end),'[]'::jsonb)) into v_page from jsonb_array_elements(v_page->'items')x;
  end if;
  v_rows:=coalesce(case when p_module='rua_oportunidades' then v_page->'opportunities' else v_page->'items' end,'[]'::jsonb);
  if jsonb_array_length(v_rows)<>v_count then raise exception 'incomplete export' using errcode='22023';end if;
  v_result:=jsonb_build_object('rows',v_rows,'count',v_count);
 end if;
 if (v_result->>'count')::bigint>5000 then raise exception 'export exceeds 5000 rows' using errcode='54000';end if;
 return v_result;
end$$;
revoke all on function public.module_export(text,jsonb) from public,anon;
grant execute on function public.module_export(text,jsonb) to authenticated;
notify pgrst,'reload schema';
