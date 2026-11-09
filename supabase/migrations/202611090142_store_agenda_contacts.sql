-- Follow-up results are append-only. Dates remain on their native operational source.
alter table public.customer_purchase_interests add column next_contact_on date check(next_contact_on is null or (isfinite(next_contact_on) and next_contact_on between '2020-01-01' and '2099-12-31'));
create table public.store_agenda_contacts (
 id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores(id),
 source_kind text not null check(source_kind in('quotation_contact','quotation_expiry','interest','aftersale')),
 source_id uuid not null,sale_id uuid,
 actor_id uuid not null references auth.users(id),request_key uuid not null,
 result text not null check(length(trim(result)) between 3 and 500),previous_on date,next_on date,
 created_at timestamptz not null default now(),unique(store_id,request_key),
 foreign key(sale_id,store_id) references public.sales(id,store_id)
);
create index store_agenda_contacts_source_idx on public.store_agenda_contacts(store_id,source_kind,source_id,created_at desc,id desc);
create index store_agenda_contacts_sale_idx on public.store_agenda_contacts(store_id,sale_id,created_at desc,id desc) where sale_id is not null;
alter table public.store_agenda_contacts enable row level security;
revoke all on public.store_agenda_contacts from public,anon,authenticated;
create policy store_agenda_contacts_no_direct_access on public.store_agenda_contacts for all to authenticated using(false) with check(false);

create function private.anonymize_store_agenda_contacts()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.full_name='Titular anonimizado' and old.full_name is distinct from new.full_name and new.phone='' and new.email='' then
  update public.store_agenda_contacts contact set result='[anonimizado]' where
   (contact.source_kind in('quotation_contact','quotation_expiry') and exists(select 1 from public.store_quotations q join public.customers c on c.id=q.customer_id where q.id=contact.source_id and c.cpf=new.cpf))
   or (contact.source_kind='interest' and exists(select 1 from public.customer_purchase_interests i where i.id=contact.source_id and i.cpf=new.cpf))
   or (contact.source_kind='aftersale' and exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where s.id=contact.sale_id and c.cpf=new.cpf));
 end if;
 return new;
end$$;
revoke all on function private.anonymize_store_agenda_contacts() from public,anon,authenticated;
create trigger anonymize_store_agenda_contacts after update on public.customers for each row execute function private.anonymize_store_agenda_contacts();

create function private.store_agenda_context(p_kind text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access();v jsonb;
begin
 if p_kind in('quotation_contact','quotation_expiry') then
  select jsonb_build_object('store_id',q.store_id,'due_on',case when p_kind='quotation_expiry' then q.valid_until else q.next_contact_on end,
   'version',md5(to_jsonb(q)::text),'open',q.stage in('open','sent')) into v
  from public.store_quotations q where q.id=p_id and q.store_id=v_store
   and (private.store_sees_all() or q.created_by=(select auth.uid())) and private.crm_can_customer(q.customer_id);
 elsif p_kind='interest' then
  select jsonb_build_object('store_id',i.store_id,'due_on',i.next_contact_on,'version',md5(to_jsonb(i)::text),'open',i.stage in('saved','contacted')) into v
  from public.customer_purchase_interests i where i.id=p_id and i.store_id=v_store
   and (private.store_sees_all() or exists(select 1 from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null and private.crm_can_customer(c.id)));
 elsif p_kind='aftersale' then
  select jsonb_build_object('store_id',e.store_id,'due_on',e.scheduled_on,'sale_id',e.sale_id,
   'version',md5(to_jsonb(e)::text||coalesce(u.id::text,'')),
   'open',coalesce(u.status,e.kind) in('delivery_scheduled','exchange_requested','return_requested','in_review')
     and not exists(select 1 from public.store_aftersale_events newer where newer.sale_id=e.sale_id and (newer.created_at,newer.id)>(e.created_at,e.id))) into v
  from public.store_aftersale_events e join public.sales s on s.id=e.sale_id and s.store_id=v_store
  left join lateral(select f.id,f.status from public.case_followup_updates f where f.event_id=e.id order by f.created_at desc,f.id desc limit 1)u on true
  where e.id=p_id and e.store_id=v_store and private.crm_can_application(s.application_id);
 end if;
 if v is null then raise exception 'agenda source unavailable' using errcode='42501';end if;
 return v;
end$$;
revoke all on function private.store_agenda_context(text,uuid) from public,anon,authenticated;

create function public.store_agenda_contact(p_kind text,p_id uuid,p_version text,p_request_key uuid,p_result text,p_next_on date)
returns uuid language plpgsql security definer set search_path='' as $$
declare v jsonb;v_store uuid:=private.store_modules_access();v_saved public.store_agenda_contacts;v_id uuid;v_event public.store_aftersale_events;
begin
 if p_request_key is null or p_result is null or length(trim(p_result)) not between 3 and 500
 or (p_next_on is not null and (not isfinite(p_next_on) or p_next_on<(now() at time zone 'America/Sao_Paulo')::date or p_next_on>'2099-12-31'))
 then raise exception 'invalid contact' using errcode='22023';end if;
 -- Serialize native source changes before comparing the rendered version.
 if p_kind in('quotation_contact','quotation_expiry') then perform 1 from public.store_quotations where id=p_id and store_id=v_store for update;
 elsif p_kind='interest' then perform 1 from public.customer_purchase_interests where id=p_id and store_id=v_store for update;
 elsif p_kind='aftersale' then
  perform 1 from public.sales s join public.store_aftersale_events e on e.sale_id=s.id where e.id=p_id and s.store_id=v_store for update of s;
  -- The operator's follow-up RPC locks this event; serialize its resolution too.
  perform 1 from public.store_aftersale_events where id=p_id and store_id=v_store for update;
 end if;
 v:=private.store_agenda_context(p_kind,p_id);
 select * into v_saved from public.store_agenda_contacts where store_id=v_store and request_key=p_request_key;
 if found then
  if v_saved.source_kind<>p_kind or v_saved.source_id<>p_id or v_saved.actor_id<>(select auth.uid()) or v_saved.result<>trim(p_result) or v_saved.next_on is distinct from p_next_on then raise exception 'request reused' using errcode='22023';end if;
  return v_saved.id;
 end if;
 if not (v->>'open')::boolean then raise exception 'source closed' using errcode='55000';end if;
 if p_version is null or p_version is distinct from v->>'version' then raise exception 'source changed' using errcode='40001';end if;
 if p_kind='quotation_expiry' and p_next_on is null then raise exception 'validity required' using errcode='22023';end if;
 if p_kind='quotation_contact' then update public.store_quotations set next_contact_on=p_next_on,updated_at=clock_timestamp() where id=p_id;
 elsif p_kind='quotation_expiry' then update public.store_quotations set valid_until=p_next_on,updated_at=clock_timestamp() where id=p_id;
 elsif p_kind='interest' then update public.customer_purchase_interests set next_contact_on=p_next_on,stage='contacted',updated_at=clock_timestamp() where id=p_id;
 else
  select * into v_event from public.store_aftersale_events where id=p_id;
  perform public.store_add_aftersale_event(v_event.sale_id,p_request_key,
   case when v_event.kind='delivery_scheduled' and p_next_on is not null then 'delivery_scheduled' else 'in_review' end,p_next_on,trim(p_result));
 end if;
 insert into public.store_agenda_contacts(store_id,source_kind,source_id,sale_id,actor_id,request_key,result,previous_on,next_on)
 values(v_store,p_kind,p_id,(v->>'sale_id')::uuid,(select auth.uid()),p_request_key,trim(p_result),(v->>'due_on')::date,p_next_on) returning id into v_id;
 return v_id;
end$$;
revoke all on function public.store_agenda_contact(text,uuid,text,uuid,text,date) from public,anon;
grant execute on function public.store_agenda_contact(text,uuid,text,uuid,text,date) to authenticated;

create function public.store_agenda_contact_history(p_kind text,p_id uuid,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v jsonb:=private.store_agenda_context(p_kind,p_id);v_result jsonb;
begin
 if p_page is null or p_page not between 1 and 1000000 then raise exception 'invalid page' using errcode='22023';end if;
 with visible as materialized (
  select c.id,c.result,c.previous_on,c.next_on,c.created_at,coalesce(m.display_name,'Usuário da loja') responsible_name
  from public.store_agenda_contacts c left join public.user_memberships m on m.user_id=c.actor_id
  where c.store_id=(v->>'store_id')::uuid and
   ((p_kind='aftersale' and c.sale_id=(v->>'sale_id')::uuid) or (p_kind<>'aftersale' and c.source_kind=p_kind and c.source_id=p_id))
 ), page as(select * from visible order by created_at desc,id desc limit 25 offset (p_page-1)*25)
 select jsonb_build_object('count',(select count(*) from visible),'items',coalesce((select jsonb_agg(to_jsonb(p) order by created_at desc,id desc) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end$$;
revoke all on function public.store_agenda_contact_history(text,uuid,integer) from public,anon;
grant execute on function public.store_agenda_contact_history(text,uuid,integer) to authenticated;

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
  select 'interest:'||i.id,'interest',i.id,coalesce(c.full_name,i.contact_name),i.description,i.next_contact_on,i.stage,null::uuid,c.id
  from public.customer_purchase_interests i
  left join lateral (
   select c.id,c.full_name from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null
   and private.crm_can_customer(c.id) order by c.id limit 1
  )c on true
  where i.store_id=v_store and i.stage in('saved','contacted') and (v_all or c.full_name is not null)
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
  'items',coalesce((select jsonb_agg((to_jsonb(p)||case when p_page_size=25 then jsonb_build_object('version',private.store_agenda_context(p.kind,p.source_id)->>'version','last_contact',(select to_jsonb(c) from (select a.result,a.created_at,coalesce(m.display_name,'Usuário da loja') responsible_name from public.store_agenda_contacts a left join public.user_memberships m on m.user_id=a.actor_id where a.store_id=v_store and ((p.kind='aftersale' and a.sale_id=p.sale_id) or (p.kind<>'aftersale' and a.source_kind=p.kind and a.source_id=p.source_id)) order by a.created_at desc,a.id desc limit 1)c)) else '{}'::jsonb end) order by p.due_on nulls last,p.kind,p.id) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
