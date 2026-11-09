-- Share a reminder only by explicit assignment; existing personal rows stay private.
alter table public.operator_tasks
 add column assignee_id uuid references auth.users(id),
 add column priority text not null default 'normal' check (priority in ('high','normal','low')),
 add column updated_at timestamptz not null default now();
create index operator_tasks_assignee_idx on public.operator_tasks(assignee_id,done_at,due_at) where assignee_id is not null;

create function private.guard_operator_task_queue()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.id<>old.id or new.created_by<>old.created_by) then
  raise exception 'task identity is immutable' using errcode='42501';
 end if;
 if new.assignee_id is not null and (tg_op='INSERT' or new.assignee_id is distinct from old.assignee_id) then
  if not exists(select 1 from public.user_memberships where user_id=new.assignee_id and role='operator' and active) then
   raise exception 'assignee must be an active operator' using errcode='22023';
  end if;
 end if;
 new.updated_at:=clock_timestamp();
 return new;
end$$;
revoke all on function private.guard_operator_task_queue() from public,anon,authenticated;
create trigger operator_task_queue_guard before insert or update on public.operator_tasks for each row execute function private.guard_operator_task_queue();
drop policy operator_tasks_read on public.operator_tasks;
create policy operator_tasks_read on public.operator_tasks for select to authenticated
 using ((select private.is_operator()) and (created_by=(select auth.uid()) or assignee_id=(select auth.uid())));
-- Direct writes remain author-only. The assignee can change completion only through the RPC.

create function public.operator_task_queue(p_page integer default 1,p_query text default '',p_status text default 'open',p_priority text default '',p_scope text default 'responsible')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();v_start timestamptz:=date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';v_end timestamptz;v_result jsonb;
begin
 if v_uid is null or not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 if p_status is null or p_status not in ('open','overdue','today','upcoming','done') or p_scope is null or p_scope not in ('responsible','created','participating') or p_priority is null or p_priority not in ('','high','normal','low') then raise exception 'invalid filter' using errcode='22023';end if;
 v_end:=v_start+interval '1 day';
 with visible as (
  select t.*,(t.done_at is null and t.due_at<now()) overdue,coalesce(a.display_name,'Operador '||left(coalesce(t.assignee_id,t.created_by)::text,8)) responsible_name,
   coalesce(c.display_name,'Operador '||left(t.created_by::text,8)) creator_name
  from public.operator_tasks t
  left join public.user_memberships a on a.user_id=coalesce(t.assignee_id,t.created_by)
  left join public.user_memberships c on c.user_id=t.created_by
  where (t.created_by=v_uid or t.assignee_id=v_uid)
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

create function public.operator_task_queue_save(p_id uuid,p_title text,p_due_at timestamptz,p_priority text,p_assignee_id uuid,p_expected_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();v_task public.operator_tasks;
begin
 if v_uid is null or not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 if p_title is null or length(trim(p_title)) not between 2 and 200 or p_due_at is null or not isfinite(p_due_at) or p_priority is null or p_priority not in ('high','normal','low') then raise exception 'invalid task' using errcode='22023';end if;
 if p_assignee_id is not null and not exists(select 1 from public.user_memberships where user_id=p_assignee_id and role='operator' and active) then raise exception 'active operator required' using errcode='22023';end if;
 if p_id is null then
  insert into public.operator_tasks(title,due_at,priority,assignee_id,created_by) values(trim(p_title),p_due_at,p_priority,p_assignee_id,v_uid) returning * into v_task;
 else
  select * into v_task from public.operator_tasks where id=p_id for update;
  if not found or v_task.created_by<>v_uid then raise exception 'task author required' using errcode='42501';end if;
  if p_expected_updated_at is null or v_task.updated_at<>p_expected_updated_at then raise exception 'task changed; refresh' using errcode='40001';end if;
  if v_task.done_at is not null then raise exception 'reopen before editing' using errcode='22023';end if;
  update public.operator_tasks set title=trim(p_title),due_at=p_due_at,priority=p_priority,assignee_id=p_assignee_id,
   notified_at=case when due_at is distinct from p_due_at or assignee_id is distinct from p_assignee_id then null else notified_at end
   where id=p_id returning * into v_task;
 end if;
 insert into public.audit_events(actor_id,event_type,details) values(v_uid,'operator.task_scheduled',jsonb_build_object('task_id',v_task.id,'assignee_id',v_task.assignee_id,'priority',v_task.priority,'due_at',v_task.due_at));
 return jsonb_build_object('id',v_task.id,'updated_at',v_task.updated_at);
end$$;

create function public.operator_task_queue_complete(p_id uuid,p_done boolean,p_expected_updated_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();v_task public.operator_tasks;
begin
 if v_uid is null or not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 select * into v_task from public.operator_tasks where id=p_id for update;
 if not found or (v_task.created_by<>v_uid and coalesce(v_task.assignee_id,v_task.created_by)<>v_uid) then raise exception 'task participant required' using errcode='42501';end if;
 if p_expected_updated_at is null or v_task.updated_at<>p_expected_updated_at then raise exception 'task changed; refresh' using errcode='40001';end if;
 if p_done is null then raise exception 'invalid completion' using errcode='22023';end if;
 update public.operator_tasks set done_at=case when p_done then coalesce(done_at,now()) else null end,
  notified_at=case when p_done then notified_at else null end where id=p_id;
 insert into public.audit_events(actor_id,event_type,details) values(v_uid,'operator.task_completion',jsonb_build_object('task_id',p_id,'done',p_done));
end$$;

revoke all on function public.operator_task_queue(integer,text,text,text,text),public.operator_task_queue_save(uuid,text,timestamptz,text,uuid,timestamptz),public.operator_task_queue_complete(uuid,boolean,timestamptz) from public,anon;
grant execute on function public.operator_task_queue(integer,text,text,text,text),public.operator_task_queue_save(uuid,text,timestamptz,text,uuid,timestamptz),public.operator_task_queue_complete(uuid,boolean,timestamptz) to authenticated;

-- Keep the existing cron and delivery rules; route the reminder to its current responsible person.
create or replace function public.notify_due_tasks()
returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer;
begin
 if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501';end if;
 with due as (
  update public.operator_tasks set notified_at=now()
  where done_at is null and notified_at is null and due_at<=now()
  returning coalesce(assignee_id,created_by) user_id,title,application_id,sale_id
 ), inserted as (
  insert into public.user_notifications(user_id,store_id,application_id,event_type,href,details)
  select d.user_id,coalesce(a.store_id,s.store_id),d.application_id,'task.due','/operador/pendencias',jsonb_build_object('title',left(d.title,120))
  from due d left join public.applications a on a.id=d.application_id left join public.sales s on s.id=d.sale_id
  where coalesce(a.store_id,s.store_id) is not null
  returning 1
 ) select count(*) into v_count from inserted;
 return v_count;
end$$;
notify pgrst,'reload schema';
