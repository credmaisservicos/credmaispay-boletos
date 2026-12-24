CREATE OR REPLACE FUNCTION public.operator_task_queue_save(p_id uuid, p_title text, p_due_at timestamp with time zone, p_priority text, p_assignee_id uuid, p_expected_updated_at timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
