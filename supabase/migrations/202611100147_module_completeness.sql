-- Open exceptions: count and page share one snapshot; the legacy RPC stays available.
create function public.operator_reconciliation_page(p_kind text default null,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
 if auth.uid() is null or not coalesce((select private.is_operator()),false) then
  raise exception 'operator access required' using errcode='42501';
 end if;
 if p_page is null or p_page not between 1 and 1000000 or
  (p_kind is not null and p_kind not in('unknown_charge','duplicate_payment','payment_problem','payout_event','payout_stuck')) then
  raise exception 'invalid reconciliation filters' using errcode='22023';
 end if;
 with filtered as materialized (
  select x.*,st.name store_name from private.reconciliation_items() x
  left join public.stores st on st.id=x.store_id
  where p_kind is null or x.kind=p_kind
 ), totals as (
  select count(*) item_count from filtered
 ), bounds as (
  select item_count,least(p_page,greatest(1,ceil(item_count/100.0)::integer)) page from totals
 ), items as (
  select * from filtered order by happened_at desc nulls last,kind,ref
  limit 100 offset ((select page from bounds)-1)*100
 )
 select jsonb_build_object('count',b.item_count,'page',b.page,'page_size',100,
  'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.happened_at desc nulls last,i.kind,i.ref) from items i),'[]'::jsonb))
 into v_result from bounds b;
 return v_result;
end $$;
revoke all on function public.operator_reconciliation_page(text,integer) from public,anon;
grant execute on function public.operator_reconciliation_page(text,integer) to authenticated;

create or replace function public.operator_insights(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 7), 365));
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'days', v_days,
    'funnel', jsonb_build_object(
      'forms', (select count(*) from public.pre_applications where created_at >= v_since),
      'submitted', (select count(*) from public.applications where submitted_at >= v_since),
      'approved', (select count(*) from public.applications where submitted_at >= v_since and status in ('approved', 'sale_completed')),
      'sales', (select count(*) from public.sales where created_at >= v_since and status <> 'cancelled'),
      'paid_off', (select count(*) from public.sales s where s.created_at >= v_since and s.status <> 'cancelled'
        and not exists (select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')))),
    'by_store', coalesce((select jsonb_agg(x order by (x ->> 'submitted')::int desc) from (
      select jsonb_build_object('store_id', st.id, 'store', st.name, 'submitted', count(a.*), 'approved', count(a.*) filter (where a.status in ('approved', 'sale_completed')),
        'rejected', count(a.*) filter (where a.status = 'rejected'),
        'forms', (select count(*) from public.pre_applications p where p.store_id = st.id and p.created_at >= v_since)) as x
      from public.stores st left join public.applications a on a.store_id = st.id and a.submitted_at >= v_since
      where st.active and st.slug not like 'loja-teste-qa-%' group by st.id) q), '[]'::jsonb),
    'by_hour', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from submitted_at at time zone 'America/Sao_Paulo')::int as h, count(*) as n from public.applications where submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_weekday', coalesce((select jsonb_object_agg(w, n) from (select extract(dow from submitted_at at time zone 'America/Sao_Paulo')::int as w, count(*) as n from public.applications where submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_city', coalesce((select jsonb_agg(x order by (x ->> 'cents')::bigint desc) from (
      select jsonb_build_object('city', coalesce(nullif(c.city, ''), 'sem cidade') || coalesce('/' || c.state, ''), 'sales', count(*), 'cents', sum(s.sale_amount_cents)) as x
      from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
      where s.created_at >= v_since and s.status <> 'cancelled' group by c.city, c.state order by sum(s.sale_amount_cents) desc limit 15) q), '[]'::jsonb),
    'by_segment', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('segment', coalesce(st.segment, 'outros'), 'sales', count(*), 'avg_cents', round(avg(s.sale_amount_cents))) as x
      from public.sales s join public.stores st on st.id = s.store_id where s.created_at >= v_since and s.status <> 'cancelled' group by st.segment) q), '[]'::jsonb),
    'agreements', jsonb_build_object('count', (select count(*) from public.agreements where created_at >= v_since),
      'discount_cents', (select coalesce(sum(discount_cents), 0) from public.agreements where created_at >= v_since),
      'total_cents', (select coalesce(sum(total_cents), 0) from public.agreements where created_at >= v_since)),
    'cancellations', jsonb_build_object('sales', (select count(*) from public.sales where status = 'cancelled' and created_at >= v_since),
      'requests', (select count(*) from public.sale_cancellation_requests where created_at >= v_since),
      'returns', (select count(*) from public.sale_cancellation_requests where created_at >= v_since and kind = 'devolucao')),
    'inactive_stores', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'last', (select max(a.submitted_at) from public.applications a where a.store_id = st.id)))
      from public.stores st where st.active and st.slug not like 'loja-teste-qa-%'
        and not exists (select 1 from public.applications a where a.store_id = st.id and a.submitted_at > now() - interval '30 days')), '[]'::jsonb),
    'refusal_alerts', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('id', st.id, 'name', st.name, 'rejected', count(*) filter (where a.status = 'rejected'), 'decided', count(*)) as x
      from public.stores st join public.applications a on a.store_id = st.id
      where a.submitted_at >= v_since and a.status in ('approved', 'sale_completed', 'rejected') and st.slug not like 'loja-teste-qa-%'
      group by st.id having count(*) >= 5 and count(*) filter (where a.status = 'rejected')::numeric / count(*) > 0.5) q), '[]'::jsonb),
    'contacts_to_fix', (select count(*) from public.customers c where length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) < 10 or coalesce(c.email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    'first_unpaid', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('application_id', s.application_id, 'name', c.full_name, 'store', st.name, 'due_on', i.due_on, 'cents', i.amount_cents) as x
      from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id
      where i.installment_number = 1 and i.status not in ('paid', 'cancelled') and i.due_on < v_today and s.status = 'active' and i.agreement_id is null
      order by i.due_on limit 50) q), '[]'::jsonb)
  );
end; $$;
revoke all on function public.operator_insights(integer) from public,anon;
grant execute on function public.operator_insights(integer) to authenticated;

-- Add only authorized contact fields; keep the current agenda context and history.
create or replace function private.store_agenda_data(p_page integer default 1,p_query text default '',p_kind text default '',p_period text default 'open',p_page_size integer default 25)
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
  select q.*,c.full_name customer_name,c.phone customer_phone from public.store_quotations q
  join public.customers c on c.id=q.customer_id and c.store_id=v_store
  where q.store_id=v_store and q.stage in('open','sent')
  and (v_all or q.created_by=v_actor) and private.crm_can_customer(q.customer_id)
 ), latest_aftersales as materialized (
  -- A sale has one operational timeline; later native events supersede earlier events.
  select distinct on(e.sale_id) e.*,c.full_name customer_name,a.sale_description,c.phone customer_phone
  from public.store_aftersale_events e
  join public.sales s on s.id=e.sale_id and s.store_id=v_store
  join public.applications a on a.id=s.application_id and a.store_id=v_store
  join public.customers c on c.id=a.customer_id and c.store_id=v_store
  where e.store_id=v_store and private.crm_can_application(a.id)
  order by e.sale_id,e.created_at desc,e.id desc
 ), items as (
  select 'quotation_contact:'||q.id id,'quotation_contact' kind,q.id source_id,q.customer_name,
   q.description title,q.next_contact_on due_on,q.stage status,null::uuid sale_id,q.customer_id,q.customer_phone phone
  from quotes q where q.next_contact_on is not null
  union all
  select 'quotation_expiry:'||q.id,'quotation_expiry',q.id,q.customer_name,q.description,q.valid_until,q.stage,null::uuid,q.customer_id,q.customer_phone from quotes q
  union all
  select 'interest:'||i.id,'interest',i.id,coalesce(c.full_name,i.contact_name),i.description,i.next_contact_on,i.stage,null::uuid,c.id,coalesce(nullif(c.phone,''),i.contact_phone)
  from public.customer_purchase_interests i
  left join lateral (
   select c.id,c.full_name,c.phone from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null
   and private.crm_can_customer(c.id) order by c.id limit 1
  )c on true
  where i.store_id=v_store and i.stage in('saved','contacted') and (v_all or c.full_name is not null)
  union all
  select 'aftersale:'||e.id,'aftersale',e.id,e.customer_name,coalesce(e.sale_description,'Pós-venda'),e.scheduled_on,coalesce(u.status,e.kind),e.sale_id,null::uuid,e.customer_phone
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
  'items',coalesce((select jsonb_agg((to_jsonb(p)||case when p_page_size=25 then jsonb_build_object('version',private.store_agenda_context(p.kind,p.source_id)->>'version','last_contact',(select to_jsonb(c) from (select a.result,a.created_at,coalesce(m.display_name,'Usuário da loja') responsible_name from public.store_agenda_contacts a left join public.user_memberships m on m.user_id=a.actor_id where a.store_id=v_store and ((p.kind='aftersale' and a.sale_id=p.sale_id) or (p.kind<>'aftersale' and a.source_kind=p.kind and a.source_id=p.source_id)) order by a.created_at desc,a.id desc limit 1)c)) else '{}'::jsonb end) order by p.due_on nulls last,p.kind,p.id) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
revoke all on function private.store_agenda_data(integer,text,text,text,integer) from public,anon,authenticated;

-- Existing goals and historical seller rankings are preserved. Only new individual goals
-- require an active member of the same store, including direct PostgREST inserts.
alter policy store_goals_insert on public.store_goals with check (
 store_id=(select private.current_store_id()) and (select private.is_store_admin())
 and created_by=(select auth.uid())
 and (user_id is null or exists (
  select 1 from public.user_memberships m where m.store_id=store_goals.store_id
   and m.user_id=store_goals.user_id and m.active and m.role in('store_admin','store_staff')
 ))
);

-- The application only edits the amount. Identity and attribution remain immutable
-- through direct PostgREST PATCH as well as the native action.
revoke update on public.store_goals from authenticated;
grant update(target_cents) on public.store_goals to authenticated;
