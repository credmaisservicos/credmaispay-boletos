alter table public.operator_tasks
 add column customer_request_id uuid references public.customer_requests(id) on delete set null,
 add column aftersale_event_id uuid references public.store_aftersale_events(id) on delete set null,
 add constraint operator_task_single_protocol check(num_nonnulls(customer_request_id,aftersale_event_id)<=1);
create index operator_tasks_request_idx on public.operator_tasks(customer_request_id) where customer_request_id is not null;
create index operator_tasks_aftersale_idx on public.operator_tasks(aftersale_event_id) where aftersale_event_id is not null;

create function private.operator_protocol_context(p_kind text,p_id uuid)
returns table(application_id uuid,sale_id uuid) language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 if p_kind='' and p_id is null then return query select null::uuid,null::uuid;return;end if;
 if p_kind is null or p_kind not in('atendimento','pos-venda') or p_id is null then raise exception 'invalid protocol' using errcode='22023';end if;
 if p_kind='atendimento' then
  return query select s.application_id,r.sale_id from public.customer_requests r left join public.sales s on s.id=r.sale_id where r.id=p_id;
 else
  return query select s.application_id,e.sale_id from public.store_aftersale_events e join public.sales s on s.id=e.sale_id where e.id=p_id;
 end if;
 if not found then raise exception 'protocol not found' using errcode='P0002';end if;
end$$;
revoke all on function private.operator_protocol_context(text,uuid) from public,anon,authenticated;

create function private.guard_operator_task_protocol()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_changed boolean;v_context record;
begin
 if tg_op='INSERT' then v_changed:=true;
 else v_changed:=new.customer_request_id is distinct from old.customer_request_id or new.aftersale_event_id is distinct from old.aftersale_event_id
  or ((new.customer_request_id is not null or new.aftersale_event_id is not null) and (new.application_id is distinct from old.application_id or new.sale_id is distinct from old.sale_id));end if;
 if not v_changed then return new;end if;
 if new.customer_request_id is not null and new.aftersale_event_id is not null then raise exception 'one protocol per task' using errcode='22023';end if;
 if new.customer_request_id is not null or new.aftersale_event_id is not null then
  select * into v_context from private.operator_protocol_context(case when new.customer_request_id is not null then 'atendimento' else 'pos-venda' end,coalesce(new.customer_request_id,new.aftersale_event_id));
  new.application_id:=v_context.application_id;new.sale_id:=v_context.sale_id;
 elsif tg_op='UPDATE' and (old.customer_request_id is not null or old.aftersale_event_id is not null) then
  -- Removing the case (including native FK cleanup) removes its derived purchase context too.
  new.application_id:=null;new.sale_id:=null;
 end if;
 return new;
end$$;
revoke all on function private.guard_operator_task_protocol() from public,anon,authenticated;
create trigger operator_task_protocol_guard before insert or update on public.operator_tasks for each row execute function private.guard_operator_task_protocol();

create function public.operator_task_queue_save_linked(p_id uuid,p_title text,p_due_at timestamptz,p_priority text,p_assignee_id uuid,p_expected_updated_at timestamptz,p_protocol_type text,p_protocol_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_saved jsonb;v_task public.operator_tasks;v_context record;
begin
 if auth.uid() is null or not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 select * into v_context from private.operator_protocol_context(p_protocol_type,p_protocol_id);
 v_saved:=public.operator_task_queue_save(p_id,p_title,p_due_at,p_priority,p_assignee_id,p_expected_updated_at);
 update public.operator_tasks set customer_request_id=case when p_protocol_type='atendimento' then p_protocol_id else null end,
  aftersale_event_id=case when p_protocol_type='pos-venda' then p_protocol_id else null end
  where id=(v_saved->>'id')::uuid returning * into v_task;
 insert into public.audit_events(actor_id,event_type,details) values(auth.uid(),'operator.task_protocol_linked',jsonb_build_object('task_id',v_task.id,'protocol_type',p_protocol_type,'protocol_id',p_protocol_id));
 return jsonb_build_object('id',v_task.id,'updated_at',v_task.updated_at);
end$$;
revoke all on function public.operator_task_queue_save_linked(uuid,text,timestamptz,text,uuid,timestamptz,text,uuid) from public,anon;
grant execute on function public.operator_task_queue_save_linked(uuid,text,timestamptz,text,uuid,timestamptz,text,uuid) to authenticated;

create function private.operator_task_queue_data(p_page integer default 1,p_query text default '',p_status text default 'open',p_priority text default '',p_scope text default 'responsible',p_protocol_type text default '',p_protocol_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();v_start timestamptz:=date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';v_end timestamptz;v_result jsonb;
begin
 if v_uid is null or not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 if p_status is null or p_status not in ('open','overdue','today','upcoming','done') or p_scope is null or p_scope not in ('responsible','created','participating') or p_priority is null or p_priority not in ('','high','normal','low') then raise exception 'invalid filter' using errcode='22023';end if;
 perform private.operator_protocol_context(p_protocol_type,p_protocol_id);
 v_end:=v_start+interval '1 day';
 with visible as (
  select t.*,(t.done_at is null and t.due_at<now()) overdue,coalesce(a.display_name,'Operador '||left(coalesce(t.assignee_id,t.created_by)::text,8)) responsible_name,
   coalesce(c.display_name,'Operador '||left(t.created_by::text,8)) creator_name
  from public.operator_tasks t
  left join public.user_memberships a on a.user_id=coalesce(t.assignee_id,t.created_by)
  left join public.user_memberships c on c.user_id=t.created_by
  where (t.created_by=v_uid or t.assignee_id=v_uid)
   and (p_protocol_id is null or (p_protocol_type='atendimento' and t.customer_request_id=p_protocol_id) or (p_protocol_type='pos-venda' and t.aftersale_event_id=p_protocol_id))
   and (p_scope='participating' or (p_scope='created' and t.created_by=v_uid) or (p_scope='responsible' and coalesce(t.assignee_id,t.created_by)=v_uid))
   and (p_priority='' or t.priority=p_priority)
   and (coalesce(trim(p_query),'')='' or strpos(lower(t.title),lower(left(trim(p_query),100)))>0)
   and case p_status when 'done' then t.done_at is not null
    when 'overdue' then t.done_at is null and t.due_at<now()
    when 'today' then t.done_at is null and t.due_at>=v_start and t.due_at<v_end
    when 'upcoming' then t.done_at is null and t.due_at>=v_end
    else t.done_at is null end
 ), paged as (
  select * from visible order by case priority when 'high' then 0 when 'normal' then 1 else 2 end,due_at,id
  limit 25 offset ((greatest(1,least(coalesce(p_page,1),100000))-1)*25)
 )
 select jsonb_build_object('count',(select count(*) from visible),'items',coalesce((select jsonb_agg(to_jsonb(p) order by case priority when 'high' then 0 when 'normal' then 1 else 2 end,due_at,id) from paged p),'[]'::jsonb),
  'operators',(select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(m.display_name,'Operador '||left(m.user_id::text,8))) order by coalesce(m.display_name,m.user_id::text)),'[]'::jsonb) from public.user_memberships m where m.role='operator' and m.active)) into v_result;
 return v_result;
end$$;
create or replace function public.operator_task_queue(p_page integer default 1,p_query text default '',p_status text default 'open',p_priority text default '',p_scope text default 'responsible')
returns jsonb language sql stable security definer set search_path='' as $$select private.operator_task_queue_data(p_page,p_query,p_status,p_priority,p_scope,'',null);$$;
create function public.operator_task_queue_case(p_protocol_type text,p_protocol_id uuid,p_page integer default 1,p_query text default '',p_status text default 'open',p_priority text default '',p_scope text default 'responsible')
returns jsonb language sql stable security definer set search_path='' as $$select private.operator_task_queue_data(p_page,p_query,p_status,p_priority,p_scope,p_protocol_type,p_protocol_id);$$;
revoke all on function private.operator_task_queue_data(integer,text,text,text,text,text,uuid) from public,anon,authenticated;
revoke all on function public.operator_task_queue_case(text,uuid,integer,text,text,text,text) from public,anon;
grant execute on function public.operator_task_queue_case(text,uuid,integer,text,text,text,text) to authenticated;
notify pgrst,'reload schema';
