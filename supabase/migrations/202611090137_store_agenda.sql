-- Read-only agenda: dates and completion belong exclusively to native source records.
create function public.store_agenda_page(p_page integer default 1,p_query text default '',p_kind text default '',p_period text default 'open')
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
  select * from filtered order by due_on nulls last,kind,id limit 25 offset (p_page-1)*25
 ) select jsonb_build_object('count',(select count(*) from filtered),'today',v_today,
  'items',coalesce((select jsonb_agg(to_jsonb(p) order by p.due_on nulls last,p.kind,p.id) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
revoke all on function public.store_agenda_page(integer,text,text,text) from public,anon;
grant execute on function public.store_agenda_page(integer,text,text,text) to authenticated;
