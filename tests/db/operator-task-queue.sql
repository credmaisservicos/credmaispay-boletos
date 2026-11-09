-- Run only inside an enclosing transaction and ROLLBACK: no persistent QA data.
do $$begin
 if to_regprocedure('public.operator_task_queue(integer,text,text,text,text)') is null then
  raise exception 'Missing paginated operator task queue';
 end if;
end$$;

select set_config('qa.tq.a',gen_random_uuid()::text,true);
select set_config('qa.tq.b',gen_random_uuid()::text,true);
select set_config('qa.tq.c',gen_random_uuid()::text,true);
select set_config('qa.tq.inactive',gen_random_uuid()::text,true);
select set_config('qa.tq.store_user',gen_random_uuid()::text,true);
select set_config('qa.tq.store',gen_random_uuid()::text,true);
insert into auth.users(id,email) select current_setting('qa.tq.'||v)::uuid,'qa-task-'||current_setting('qa.tq.'||v)||'@example.invalid' from unnest(array['a','b','c','inactive']) v;
insert into public.user_memberships(user_id,role,operator_role,active)
 select current_setting('qa.tq.'||v)::uuid,'operator','analyst',v<>'inactive' from unnest(array['a','b','c','inactive']) v;
insert into auth.users(id,email) values(current_setting('qa.tq.store_user')::uuid,'qa-task-store-'||current_setting('qa.tq.store_user')||'@example.invalid');
insert into public.stores(id,name,slug) values(current_setting('qa.tq.store')::uuid,'Task queue fixture','qa-tq-'||current_setting('qa.tq.store'));
insert into public.user_memberships(user_id,role,store_id) values(current_setting('qa.tq.store_user')::uuid,'store_admin',current_setting('qa.tq.store')::uuid);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.a'),'aal','aal2')::text,true);
set local role authenticated;
insert into public.operator_tasks(title,due_at,created_by)
 select 'Queue fixture '||lpad(n::text,3,'0'),now()-interval '1 day',auth.uid() from generate_series(1,325) n;
do $$declare x jsonb;t uuid;v timestamptz;r jsonb;begin
 x:=public.operator_task_queue(14,'Queue fixture','open','','responsible');
 if (x->>'count')::int<>325 or jsonb_array_length(x->'items')<>0 then raise exception 'incorrect queue last page: %',x;end if;
 x:=public.operator_task_queue(13,'Queue fixture','overdue','','responsible');
 if jsonb_array_length(x->'items')<>25 then raise exception 'truncated >300 queue';end if;
 r:=public.operator_task_queue_save(null,'Shared fixture',now()+interval '1 hour','high',current_setting('qa.tq.b')::uuid,null);
 perform set_config('qa.tq.shared',r->>'id',true);
 t:=(r->>'id')::uuid;v:=(r->>'updated_at')::timestamptz;
 r:=public.operator_task_queue_save(t,'Shared fixture revised',now()+interval '2 hours','high',current_setting('qa.tq.b')::uuid,v);
 begin perform public.operator_task_queue_save(t,'Stale edit',now(),'low',null,v);raise exception 'stale write allowed';exception when serialization_failure then null;end;
 begin perform public.operator_task_queue_save(null,'Bad assignee',now(),'normal',current_setting('qa.tq.inactive')::uuid,null);raise exception 'inactive assigned';exception when invalid_parameter_value then null;end;
 begin perform public.operator_task_queue_save(null,'Store assignee',now(),'normal',current_setting('qa.tq.store_user')::uuid,null);raise exception 'store user assigned';exception when invalid_parameter_value then null;end;
 begin update public.operator_tasks set created_by=current_setting('qa.tq.b')::uuid where id=t;raise exception 'author identity changed';exception when insufficient_privilege then null;end;
 begin perform public.operator_task_queue_save(null,'Infinite deadline','infinity'::timestamptz,'normal',null,null);raise exception 'infinite deadline allowed';exception when invalid_parameter_value then null;end;
 x:=public.operator_task_queue(1,'','open','','created');
 if x->'items'->0->>'priority'<>'high' then raise exception 'priority not sorted first';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.b'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare x jsonb;v timestamptz;begin
 x:=public.operator_task_queue(1,'','open','','responsible');
 if (x->>'count')::int<>1 then raise exception 'private tasks leaked to assignee';end if;
 select updated_at into v from public.operator_tasks where id=current_setting('qa.tq.shared')::uuid;
 begin perform public.operator_task_queue_save(current_setting('qa.tq.shared')::uuid,'Steal title',now(),'low',null,v);raise exception 'noncreator edited';exception when insufficient_privilege then null;end;
 perform public.operator_task_queue_complete(current_setting('qa.tq.shared')::uuid,true,v);
 x:=public.operator_task_queue(1,'','done','','responsible');if (x->>'count')::int<>1 then raise exception 'assignee completion failed';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.c'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.operator_tasks where id=current_setting('qa.tq.shared')::uuid) then raise exception 'private row leaked';end if;
 begin perform public.operator_task_queue_complete(current_setting('qa.tq.shared')::uuid,false,now());raise exception 'unrelated write allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
-- Reassignment immediately removes the old recipient's access; completed tasks must be reopened.
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v timestamptz;r jsonb;s timestamptz:=date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';begin
 select updated_at into v from public.operator_tasks where id=current_setting('qa.tq.shared')::uuid;
 perform public.operator_task_queue_complete(current_setting('qa.tq.shared')::uuid,false,v);
 begin perform public.operator_task_queue_complete(current_setting('qa.tq.shared')::uuid,true,v);raise exception 'stale completion allowed';exception when serialization_failure then null;end;
 select updated_at into v from public.operator_tasks where id=current_setting('qa.tq.shared')::uuid;
 perform public.operator_task_queue_save(current_setting('qa.tq.shared')::uuid,'Transferred fixture',now(),'low',current_setting('qa.tq.c')::uuid,v);
 insert into public.operator_tasks(title,due_at,created_by) values('Boundary fixture yesterday',s-interval '1 microsecond',auth.uid()),('Boundary fixture today',s,auth.uid()),('Boundary fixture tomorrow',s+interval '1 day',auth.uid());
 r:=public.operator_task_queue(1,'Boundary fixture','today','','responsible');
 if (r->>'count')::int<>1 or r->'items'->0->>'title'<>'Boundary fixture today' then raise exception 'Brasilia today boundary wrong';end if;
 r:=public.operator_task_queue(1,'Boundary fixture','upcoming','','responsible');
 if (r->>'count')::int<>1 or r->'items'->0->>'title'<>'Boundary fixture tomorrow' then raise exception 'Brasilia upcoming boundary wrong';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.b'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.operator_tasks where id=current_setting('qa.tq.shared')::uuid) then raise exception 'reassigned recipient retained access';end if;
end$$;
reset role;
-- Native authorization on every exposed RPC, not only page guards.
do $$declare u text;begin
 foreach u in array array[current_setting('qa.tq.store_user'),current_setting('qa.tq.inactive')] loop
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',u,'aal','aal2')::text,true);
  begin perform public.operator_task_queue();raise exception 'nonoperator read queue';exception when insufficient_privilege then null;end;
  begin perform public.operator_task_queue_save(null,'Forbidden task',now(),'normal',null,null);raise exception 'nonoperator saved task';exception when insufficient_privilege then null;end;
  begin perform public.operator_task_queue_complete(current_setting('qa.tq.shared')::uuid,true,now());raise exception 'nonoperator completed task';exception when insufficient_privilege then null;end;
 end loop;
 if has_function_privilege('anon','public.operator_task_queue(integer,text,text,text,text)','EXECUTE') or has_function_privilege('anon','public.operator_task_queue_save(uuid,text,timestamptz,text,uuid,timestamptz)','EXECUTE') or has_function_privilege('anon','public.operator_task_queue_complete(uuid,boolean,timestamptz)','EXECUTE') then raise exception 'anonymous RPC grant';end if;
end$$;
select 'QA_OPERATOR_TASK_QUEUE_PASS';
