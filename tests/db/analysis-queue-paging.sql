-- requires: store-agenda.sql
-- requires: operator-task-queue.sql
-- 3,050 requests prove the list has no former 3,000-record cutoff.
insert into public.applications(store_id,customer_id,request_key,status,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at,sale_description,customer_waiting)
select current_setting('qa.ag.store')::uuid,current_setting('qa.ag.customer')::uuid,gen_random_uuid(),'submitted',10000+n,1,10000+n,current_date+30,current_setting('qa.ag.admin')::uuid,now(),'Paging QA unique prefix',n=3050 from generate_series(1,3050)n;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;q jsonb;term text;begin
 select protocol into term from public.applications where sale_description='Paging QA unique prefix' order by proposed_sale_amount_cents desc limit 1;
 p:=public.operator_analysis_queue(1,'todos',term);
 if (p->>'count')::int<>1 or not (p->'items'->0->>'customer_waiting')::boolean then raise exception 'search after former cap failed';end if;
 p:=public.operator_analysis_queue(1,'todos','',current_setting('qa.ag.store')::uuid,10001,13050,false,'maior');
 if (p->>'count')::int<>3050 or jsonb_array_length(p->'items')<>40 or (p->'items'->0->>'proposed_sale_amount_cents')::int<>13050 then raise exception 'full count/order failed: %',p->>'count';end if;
 q:=public.operator_analysis_queue(1000000,'todos','',current_setting('qa.ag.store')::uuid,10001,13050,false,'maior');
 if (q->>'page')::int<>77 or jsonb_array_length(q->'items')<>10 then raise exception 'last page clamping failed';end if;
 q:=public.operator_analysis_queue(1,'na-loja','',current_setting('qa.ag.store')::uuid,10001,13050);
 if (q->>'count')::int<>1 or q->'items'->0 ? 'cpf' then raise exception 'waiting priority/privacy failed';end if;
 if (public.operator_analysis_queue(1,'todos','',current_setting('qa.ag.store')::uuid,10001,13050,true)->>'count')::int<>0 then raise exception 'mine filter failed';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin begin perform public.operator_analysis_queue();raise exception 'store accessed operator queue';exception when insufficient_privilege then null;end;end$$;
reset role;
select 'QA_ANALYSIS_QUEUE_PAGING_PASS';
