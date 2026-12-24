CREATE OR REPLACE FUNCTION public.operator_task_queue_save_linked(p_id uuid, p_title text, p_due_at timestamp with time zone, p_priority text, p_assignee_id uuid, p_expected_updated_at timestamp with time zone, p_protocol_type text, p_protocol_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
