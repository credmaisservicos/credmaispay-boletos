-- Human case records only. No agreement, installment, stock or payment mutation.
create table public.case_followup_decisions (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null unique references public.customer_renegotiation_requests(request_id),
 outcome text not null check(outcome in ('proceed','revise','declined')),
 reason text not null check(length(trim(reason)) between 3 and 1000),
 public_message text not null check(length(trim(public_message)) between 3 and 500),
 balance_cents bigint not null check(balance_cents>=0),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.case_followup_decisions enable row level security;
revoke all on public.case_followup_decisions from public,anon,authenticated;
grant select on public.case_followup_decisions to authenticated;
create policy case_followup_decisions_operator on public.case_followup_decisions for select to authenticated using((select private.is_operator()));

create table public.case_followup_updates (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.store_aftersale_events(id),
 request_key uuid not null unique,
 status text not null check(status in ('in_review','resolved')),
 notes text not null check(length(trim(notes)) between 3 and 1000),
 public_message text check(public_message is null or length(trim(public_message)) between 1 and 500),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create index case_followup_updates_event_idx on public.case_followup_updates(event_id,created_at desc,id desc);
create index case_followup_aftersale_order_idx on public.store_aftersale_events(created_at desc,id desc);
alter table public.case_followup_updates enable row level security;
revoke all on public.case_followup_updates from public,anon,authenticated;
grant select on public.case_followup_updates to authenticated;
create policy case_followup_updates_operator on public.case_followup_updates for select to authenticated using((select private.is_operator()));

create function private.case_followup_balance(p_sale_id uuid)
returns bigint language sql stable security definer set search_path='' as $$
 select case when s.status='active' then
  case when s.entry_status='pending' then s.entry_cents else 0 end
  +coalesce((select sum(i.amount_cents+private.late_charges_cents(i.amount_cents,i.due_on,(now() at time zone 'America/Sao_Paulo')::date)) from public.installments i where i.sale_id=s.id and i.status not in('paid','cancelled') and i.agreement_id is null),0)
  +coalesce((select sum(i.amount_cents+private.late_charges_cents(i.amount_cents,i.due_on,(now() at time zone 'America/Sao_Paulo')::date)) from public.agreement_installments i join public.agreements a on a.id=i.agreement_id where a.sale_id=s.id and a.status='active' and i.status='open'),0)
 else 0 end::bigint from public.sales s where s.id=p_sale_id;
$$;
revoke all on function private.case_followup_balance(uuid) from public,anon,authenticated;

create function public.case_followup_renegotiation(p_request_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not (select private.is_operator()) then raise exception 'operator required' using errcode='42501';end if;
 return (select jsonb_build_object('request_id',q.request_id,'sale_id',q.sale_id,'application_id',s.application_id,'sale_status',s.status,
 'customer_name',r.customer_name,'request_status',r.status,'created_at',q.created_at,'total_cents',q.total_cents,'entry_cents',q.entry_cents,'installments',q.installment_cents,
 'current_balance_cents',private.case_followup_balance(q.sale_id),'decision',
 (select jsonb_build_object('id',d.id,'outcome',d.outcome,'reason',d.reason,'public_message',d.public_message,'balance_cents',d.balance_cents,'created_at',d.created_at) from public.case_followup_decisions d where d.request_id=q.request_id))
 from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id join public.sales s on s.id=q.sale_id where q.request_id=p_request_id);
end $$;
revoke all on function public.case_followup_renegotiation(uuid) from public,anon;
grant execute on function public.case_followup_renegotiation(uuid) to authenticated;

create function public.case_followup_decide(p_request_id uuid,p_outcome text,p_reason text,p_expected_total bigint,p_public_message text)
returns text language plpgsql security definer set search_path='' as $$
declare q public.customer_renegotiation_requests; v_balance bigint; v_store uuid; v_app uuid; d public.case_followup_decisions;
begin
 if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501';end if;
 if p_outcome is null or p_outcome not in('proceed','revise','declined') or p_reason is null or length(trim(p_reason)) not between 3 and 1000 or p_public_message is null or length(trim(p_public_message)) not between 3 and 500 then return 'invalid';end if;
 select * into q from public.customer_renegotiation_requests where request_id=p_request_id for update;
 if not found then return 'invalid';end if;
 select * into d from public.case_followup_decisions where request_id=p_request_id;
 if found then
  if d.outcome=p_outcome and d.reason=trim(p_reason) and d.public_message=trim(p_public_message) then return 'ok';end if;
  return 'already_decided';
 end if;
 perform 1 from public.customer_requests where id=p_request_id and status in('open','answered') for update;
 if not found then return 'closed';end if;
 select store_id,application_id into v_store,v_app from public.sales where id=q.sale_id and status='active' for update;
 if not found then return 'inactive';end if;
 v_balance:=private.case_followup_balance(q.sale_id);
 if p_expected_total is distinct from v_balance then return 'changed';end if;
 if p_outcome='proceed' and (v_balance<>q.total_cents or v_balance<1) then return 'changed';end if;
 insert into public.case_followup_decisions(request_id,outcome,reason,public_message,balance_cents,created_by) values(p_request_id,p_outcome,trim(p_reason),trim(p_public_message),v_balance,auth.uid());
 insert into public.audit_events(store_id,application_id,actor_id,event_type,details) values(v_store,v_app,auth.uid(),'case.renegotiation_decided',jsonb_build_object('request_id',p_request_id,'outcome',p_outcome,'balance_cents',v_balance));
 return 'ok';
end $$;
revoke all on function public.case_followup_decide(uuid,text,text,bigint,text) from public,anon;
grant execute on function public.case_followup_decide(uuid,text,text,bigint,text) to authenticated;

create function public.case_followup_customer_decisions(p_token text,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); v_offset bigint:=(greatest(1,least(coalesce(p_page,1),1000000))::bigint-1)*20;
begin
 if v_cpf is null then return null;end if;
 return jsonb_build_object('count',(select count(*) from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id where r.cpf=v_cpf),
 'items',coalesce((select jsonb_agg(t order by t.created_at desc,t.request_id desc) from(
 select q.request_id,q.sale_id,q.created_at,q.total_cents,d.outcome,d.public_message,d.created_at as decided_at
 from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id left join public.case_followup_decisions d on d.request_id=q.request_id
 where r.cpf=v_cpf order by q.created_at desc,q.request_id desc limit 20 offset v_offset)t),'[]'::jsonb));
end $$;
revoke all on function public.case_followup_customer_decisions(text,integer) from public;
grant execute on function public.case_followup_customer_decisions(text,integer) to anon,authenticated;

create function public.case_followup_aftersales(p_token text default null,p_page integer default 1,p_sale_id uuid default null,p_status text default 'all',p_event_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_operator boolean:=p_token is null and (select private.is_operator()); v_cpf text; v_result jsonb;
 v_offset bigint:=(greatest(1,least(coalesce(p_page,1),1000000))::bigint-1)*20;
begin
 if not coalesce(v_operator,false) then
  v_cpf:=private.customer_session_cpf(p_token);
  if v_cpf is null then return null;end if;
 end if;
 if p_status is null or p_status not in('all','requests','delivery_scheduled','delivered','exchange_requested','return_requested','in_review','resolved') then return null;end if;
 with rows as materialized (
 select e.id,e.sale_id,e.kind,e.scheduled_on,e.created_at,e.notes,a.id as application_id,a.protocol,a.sale_description as product,st.name as store,c.full_name as customer_name,
 coalesce(u.status,e.kind) as status,u.public_message,u.created_at as updated_at
 from public.store_aftersale_events e join public.sales s on s.id=e.sale_id and s.store_id=e.store_id
 join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id join public.stores st on st.id=e.store_id
 left join lateral(select f.status,f.public_message,f.created_at from public.case_followup_updates f where f.event_id=e.id order by f.created_at desc,f.id desc limit 1)u on true
 where (v_operator or c.cpf=v_cpf) and (p_sale_id is null or e.sale_id=p_sale_id) and (p_event_id is null or e.id=p_event_id)
 and (p_status='all' or (p_status='requests' and e.kind in('exchange_requested','return_requested') and coalesce(u.status,e.kind)<>'resolved') or coalesce(u.status,e.kind)=p_status)
 ), page as(select * from rows order by created_at desc,id desc limit 20 offset v_offset)
 select jsonb_build_object('count',(select count(*) from rows),'items',coalesce((select jsonb_agg(
 jsonb_build_object('id',p.id,'sale_id',p.sale_id,'kind',p.kind,'status',p.status,'scheduled_on',p.scheduled_on,'created_at',p.created_at,'public_message',p.public_message,'updated_at',p.updated_at,'protocol',p.protocol,'product',p.product,'store',p.store)
 ||case when v_operator then jsonb_build_object('notes',p.notes,'application_id',p.application_id,'customer_name',p.customer_name) else '{}'::jsonb end
 order by p.created_at desc,p.id desc) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
revoke all on function public.case_followup_aftersales(text,integer,uuid,text,uuid) from public;
grant execute on function public.case_followup_aftersales(text,integer,uuid,text,uuid) to anon,authenticated;

create function public.case_followup_history(p_event_id uuid,p_page integer default 1,p_token text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_operator boolean:=p_token is null and (select private.is_operator()); v_cpf text; v_offset bigint:=(greatest(1,least(coalesce(p_page,1),1000000))::bigint-1)*20;
begin
 if not coalesce(v_operator,false) then v_cpf:=private.customer_session_cpf(p_token);if v_cpf is null then return null;end if;end if;
 if not exists(select 1 from public.store_aftersale_events e join public.sales s on s.id=e.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where e.id=p_event_id and (v_operator or c.cpf=v_cpf)) then return null;end if;
 return jsonb_build_object('count',(select count(*) from public.case_followup_updates where event_id=p_event_id),'items',coalesce((select jsonb_agg(
 jsonb_build_object('id',t.id,'status',t.status,'public_message',t.public_message,'created_at',t.created_at)||case when v_operator then jsonb_build_object('notes',t.notes) else '{}'::jsonb end order by t.created_at desc,t.id desc)
 from(select * from public.case_followup_updates where event_id=p_event_id order by created_at desc,id desc limit 20 offset v_offset)t),'[]'::jsonb));
end $$;
revoke all on function public.case_followup_history(uuid,integer,text) from public;
grant execute on function public.case_followup_history(uuid,integer,text) to anon,authenticated;

create function public.case_followup_record(p_event_id uuid,p_request_key uuid,p_status text,p_notes text,p_public_message text default null)
returns text language plpgsql security definer set search_path='' as $$
declare v_store uuid; v_app uuid; v_existing public.case_followup_updates;
begin
 if not (select private.is_operator()) then raise exception 'operator required' using errcode='42501';end if;
 if p_request_key is null or p_status is null or p_status not in('in_review','resolved') or p_notes is null or length(trim(p_notes)) not between 3 and 1000 or (p_public_message is not null and length(trim(p_public_message)) not between 1 and 500) then return 'invalid';end if;
 select e.store_id,s.application_id into v_store,v_app from public.store_aftersale_events e join public.sales s on s.id=e.sale_id where e.id=p_event_id for update of e;
 if not found then return 'invalid';end if;
 select * into v_existing from public.case_followup_updates where request_key=p_request_key;
 if found then
  if v_existing.event_id=p_event_id and v_existing.status=p_status and v_existing.notes=trim(p_notes) and v_existing.public_message is not distinct from p_public_message then return 'ok';end if;
  return 'duplicate';
 end if;
 insert into public.case_followup_updates(event_id,request_key,status,notes,public_message,created_by) values(p_event_id,p_request_key,p_status,trim(p_notes),p_public_message,auth.uid());
 insert into public.audit_events(store_id,application_id,actor_id,event_type,details) values(v_store,v_app,auth.uid(),'case.aftersale_updated',jsonb_build_object('event_id',p_event_id,'status',p_status,'public_message',p_public_message is not null));
 return 'ok';
end $$;
revoke all on function public.case_followup_record(uuid,uuid,text,text,text) from public,anon;
grant execute on function public.case_followup_record(uuid,uuid,text,text,text) to authenticated;

-- Retention keeps financial/audit records but removes free text alongside native customer anonymization.
create function private.case_followup_anonymize() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.full_name='Titular anonimizado' and old.full_name is distinct from new.full_name and new.phone='' and new.email='' then
  update public.case_followup_decisions d set reason='[anonimizado]',public_message='[anonimizado]' where d.request_id in(select id from public.customer_requests where cpf=new.cpf);
  update public.case_followup_updates f set notes='[anonimizado]',public_message=null where f.event_id in(select e.id from public.store_aftersale_events e join public.sales s on s.id=e.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=new.cpf);
 end if;
 return new;
end $$;
revoke all on function private.case_followup_anonymize() from public,anon,authenticated;
create trigger case_followup_anonymize after update of full_name on public.customers for each row execute function private.case_followup_anonymize();
