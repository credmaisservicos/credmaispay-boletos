CREATE OR REPLACE FUNCTION public.operator_task_queue_complete(p_id uuid, p_done boolean, p_expected_updated_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
