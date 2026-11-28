-- requires: case-followup.sql
-- requires: operator-task-queue.sql
-- Run after case-followup.sql and operator-task-queue.sql in the same rollback transaction.
do $$begin if to_regprocedure('public.operator_task_queue_save_linked(uuid,text,timestamptz,text,uuid,timestamptz,text,uuid)') is null then raise exception 'Missing protocol-linked task RPC';end if;end$$;
select set_config('qa.protocol.request_before',(select to_jsonb(req)::text from public.customer_requests req where id=current_setting('qa.case.request')::uuid),true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.case.finance'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare r jsonb;t public.operator_tasks;v timestamptz;e uuid;begin
 r:=public.operator_task_queue_save_linked(null,'Protocol task',now()+interval '1 day','high',current_setting('qa.case.analyst')::uuid,null,'atendimento',current_setting('qa.case.request')::uuid);
 perform set_config('qa.protocol.task',r->>'id',true);
 select * into t from public.operator_tasks where id=(r->>'id')::uuid;
 if t.customer_request_id<>current_setting('qa.case.request')::uuid or t.sale_id<>current_setting('qa.case.sale')::uuid or t.application_id<>current_setting('qa.case.app')::uuid then raise exception 'source context not derived';end if;
 v:=t.updated_at;
 begin perform public.operator_task_queue_save_linked(t.id,'Stale',now(),'low',null,now()-interval '1 day','atendimento',t.customer_request_id);raise exception 'stale link edit allowed';exception when serialization_failure then null;end;
 begin perform public.operator_task_queue_save_linked(null,'Unknown',now(),'normal',null,null,'atendimento',gen_random_uuid());raise exception 'unknown protocol accepted';exception when no_data_found then null;end;
 select (x->>'id')::uuid into e from jsonb_array_elements(public.case_followup_aftersales(null,1,current_setting('qa.case.sale')::uuid,'all',null)->'items')x limit 1;
 perform set_config('qa.protocol.event',e::text,true);
 r:=public.operator_task_queue_save_linked(t.id,'Protocol task',t.due_at,'normal',t.assignee_id,v,'pos-venda',e);
 select * into t from public.operator_tasks where id=t.id;
 if t.customer_request_id is not null or t.aftersale_event_id<>e then raise exception 'link switch failed';end if;
 r:=public.operator_task_queue_case('pos-venda',e,1,'','open','','participating');
 if (r->>'count')::int<>1 then raise exception 'exact protocol filter failed';end if;
 r:=public.operator_task_queue_save(t.id,'Legacy edit',t.due_at,'normal',t.assignee_id,t.updated_at);
 select * into t from public.operator_tasks where id=(r->>'id')::uuid;
 if t.aftersale_event_id<>e then raise exception 'legacy save erased link';end if;
 r:=public.operator_task_queue_save_linked(t.id,'Unlink task',t.due_at,'normal',t.assignee_id,t.updated_at,'',null);
 select * into t from public.operator_tasks where id=(r->>'id')::uuid;
 if t.customer_request_id is not null or t.aftersale_event_id is not null or t.application_id is not null or t.sale_id is not null then raise exception 'unlink retained derived context';end if;
 r:=public.operator_task_queue_save_linked(t.id,'Relink task',t.due_at,'normal',t.assignee_id,t.updated_at,'pos-venda',e);
 select * into t from public.operator_tasks where id=(r->>'id')::uuid;
 begin update public.operator_tasks set customer_request_id=current_setting('qa.case.request')::uuid where id=t.id;raise exception 'two protocols allowed';exception when invalid_parameter_value then null;end;
 perform public.operator_task_queue_complete(t.id,true,t.updated_at);
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.c'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.operator_tasks where id=current_setting('qa.protocol.task')::uuid) then raise exception 'private linked task leaked';end if;
 if (public.operator_task_queue_case('pos-venda',current_setting('qa.protocol.event')::uuid,1,'','done','','participating')->>'count')::int<>0 then raise exception 'case filter exposed another operator task';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.case.owner'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin begin perform public.operator_task_queue_case('atendimento',current_setting('qa.case.request')::uuid);raise exception 'store read operator tasks';exception when insufficient_privilege then null;end;end$$;
reset role;
do $$begin
 -- Compare the full source row using the fixture owner, after the authenticated operations.
 if (select to_jsonb(req)::text from public.customer_requests req where id=current_setting('qa.case.request')::uuid)<>current_setting('qa.protocol.request_before') then raise exception 'task changed source request';end if;
 if (select to_jsonb(s)::text from public.sales s where id=current_setting('qa.case.sale')::uuid)<>current_setting('qa.case.sale_before') or (select jsonb_agg(to_jsonb(i) order by id)::text from public.installments i where sale_id=current_setting('qa.case.sale')::uuid)<>current_setting('qa.case.installments_before') then raise exception 'task changed financial records';end if;
 if has_function_privilege('anon','public.operator_task_queue_save_linked(uuid,text,timestamptz,text,uuid,timestamptz,text,uuid)','execute') or has_function_privilege('authenticated','private.operator_protocol_context(text,uuid)','execute') then raise exception 'protocol helper grant exposed';end if;
end$$;
select 'QA_TASK_PROTOCOLS_PASS';
