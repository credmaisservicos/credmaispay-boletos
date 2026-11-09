-- Integrator runs after migration 132 in an enclosing transaction and ROLLBACK.
select set_config('qa.case.store',gen_random_uuid()::text,true);
select set_config('qa.case.owner',gen_random_uuid()::text,true);
select set_config('qa.case.finance',gen_random_uuid()::text,true);
select set_config('qa.case.analyst',gen_random_uuid()::text,true);
select set_config('qa.case.customer',gen_random_uuid()::text,true);
select set_config('qa.case.app',gen_random_uuid()::text,true);
select set_config('qa.case.sale',gen_random_uuid()::text,true);
select set_config('qa.case.token',replace(gen_random_uuid()::text,'-','')||'case1234567',true);
insert into auth.users(id,email) select current_setting('qa.case.'||k)::uuid,current_setting('qa.case.'||k)||'@example.invalid' from unnest(array['owner','finance','analyst']) k;
insert into public.stores(id,name,slug) values(current_setting('qa.case.store')::uuid,'Case Followup QA','case-'||current_setting('qa.case.store'));
insert into public.user_memberships(user_id,store_id,role) values(current_setting('qa.case.owner')::uuid,current_setting('qa.case.store')::uuid,'store_admin');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.case.finance')::uuid,'operator','finance'),(current_setting('qa.case.analyst')::uuid,'operator','analyst');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values(current_setting('qa.case.customer')::uuid,current_setting('qa.case.store')::uuid,'Case Customer QA','19100000132','11900000132','case@example.invalid',current_setting('qa.case.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
 values(current_setting('qa.case.app')::uuid,gen_random_uuid(),current_setting('qa.case.store')::uuid,current_setting('qa.case.customer')::uuid,10001,1,10001,current_date+30,current_setting('qa.case.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
 values(current_setting('qa.case.sale')::uuid,current_setting('qa.case.store')::uuid,current_setting('qa.case.app')::uuid,10001,0,1,10001,10001,current_setting('qa.case.owner')::uuid);
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents) values(current_setting('qa.case.store')::uuid,current_setting('qa.case.sale')::uuid,1,current_date+30,10001);
select set_config('qa.case.sale_before',(select to_jsonb(s)::text from public.sales s where id=current_setting('qa.case.sale')::uuid),true);
select set_config('qa.case.installments_before',(select jsonb_agg(to_jsonb(i) order by id)::text from public.installments i where sale_id=current_setting('qa.case.sale')::uuid),true);
insert into public.customer_sessions(cpf,token_hash) values('19100000132',encode(extensions.digest(current_setting('qa.case.token'),'sha256'),'hex'));
select set_config('qa.case.foreign_token',replace(gen_random_uuid()::text,'-','')||'case7654321',true);
insert into public.customer_sessions(cpf,token_hash) values('19100000133',encode(extensions.digest(current_setting('qa.case.foreign_token'),'sha256'),'hex'));
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select set_config('qa.case.request',(public.customer_renegotiation(current_setting('qa.case.token'),current_setting('qa.case.sale')::uuid,1000,3,0,true,10001)->>'request_id'),true);
reset role;
-- Two hundred and five operational records, including old records beyond the first ten pages.
insert into public.store_aftersale_events(store_id,sale_id,request_key,kind,notes,created_by,created_at)
 select current_setting('qa.case.store')::uuid,current_setting('qa.case.sale')::uuid,gen_random_uuid(),'return_requested','PRIVATE STORE NOTE QA',current_setting('qa.case.owner')::uuid,now()-n*interval '1 minute' from generate_series(1,205)n;
select set_config('qa.case.event',(select id::text from public.store_aftersale_events where sale_id=current_setting('qa.case.sale')::uuid order by created_at,id limit 1),true);
select set_config('qa.case.key',gen_random_uuid()::text,true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.case.analyst'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 if public.case_followup_renegotiation(current_setting('qa.case.request')::uuid)->>'current_balance_cents'<>'10001' then raise exception 'exact balance missing';end if;
 begin perform public.case_followup_decide(current_setting('qa.case.request')::uuid,'proceed','PRIVATE REASON QA',10001,'Proposta conferida. Aguarde formalização.');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'analyst received financial capability';end if;
end$$;
reset role;
-- Changes to the original snapshot require a new proposal before proceeding.
update public.customer_renegotiation_requests set total_cents=10000 where request_id=current_setting('qa.case.request')::uuid;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.case.finance'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 if public.case_followup_decide(current_setting('qa.case.request')::uuid,'proceed','PRIVATE REASON QA',10001,'Proposta conferida. Aguarde formalização.')<>'changed' then raise exception 'stale proposal proceeded';end if;
end$$;
reset role;
update public.customer_renegotiation_requests set total_cents=10001 where request_id=current_setting('qa.case.request')::uuid;
set local role authenticated;
do $$declare r text;before_count bigint;after_count bigint;begin
 if public.case_followup_decide(current_setting('qa.case.request')::uuid,'proceed','PRIVATE REASON QA',10000,'Proposta conferida. Aguarde formalização.')<>'changed' then raise exception 'stale page proceeded';end if;
 r:=public.case_followup_decide(current_setting('qa.case.request')::uuid,'proceed','PRIVATE REASON QA',10001,'Proposta conferida. Aguarde formalização.');
 if r<>'ok' then raise exception 'human decision failed %',r;end if;
 r:=public.case_followup_decide(current_setting('qa.case.request')::uuid,'proceed','PRIVATE REASON QA',10001,'Proposta conferida. Aguarde formalização.');
 if r<>'ok' or (select count(*) from public.case_followup_decisions where request_id=current_setting('qa.case.request')::uuid)<>1 then raise exception 'decision retry duplicated';end if;
 if public.case_followup_decide(current_setting('qa.case.request')::uuid,'declined','Other reason',10001,'Outra mensagem pública')<>'already_decided' then raise exception 'decision overwritten';end if;
 select count(*) into before_count from public.user_notifications;
 r:=public.case_followup_record(current_setting('qa.case.event')::uuid,current_setting('qa.case.key')::uuid,'in_review','PRIVATE OPERATOR NOTE QA','Pedido em análise.');
 if r<>'ok' then raise exception 'followup failed';end if;
 perform public.case_followup_record(current_setting('qa.case.event')::uuid,current_setting('qa.case.key')::uuid,'in_review','PRIVATE OPERATOR NOTE QA','Pedido em análise.');
 if (select count(*) from public.case_followup_updates where request_key=current_setting('qa.case.key')::uuid)<>1 then raise exception 'followup retry duplicated';end if;
 if (public.case_followup_aftersales(null,11,null,'all')->>'count')::int<>205 or jsonb_array_length(public.case_followup_aftersales(null,11,null,'all')->'items')<>5 then raise exception 'old cases truncated';end if;
 if public.case_followup_aftersales(null,1,null,'all',current_setting('qa.case.event')::uuid)->'items'->0->>'id' is distinct from current_setting('qa.case.event') then raise exception 'old operator focused case inaccessible';end if;
 perform public.case_followup_aftersales(null,1,null,'requests');perform public.case_followup_aftersales(null,1,null,'requests');
 select count(*) into after_count from public.user_notifications;
 if before_count<>after_count then raise exception 'reads or updates created outgoing notifications';end if;
end$$;
reset role;
insert into public.case_followup_updates(event_id,request_key,status,notes,created_by,created_at)
 select current_setting('qa.case.event')::uuid,gen_random_uuid(),'in_review','PRIVATE HISTORY QA',current_setting('qa.case.finance')::uuid,now()-n*interval '1 minute' from generate_series(1,25)n;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare j jsonb;h jsonb;begin
 j:=public.case_followup_aftersales(current_setting('qa.case.token'),11,null,'all');
 if (j->>'count')::int<>205 or jsonb_array_length(j->'items')<>5 or j::text like '%PRIVATE%' or j::text like '%customer_name%' then raise exception 'customer read leaked or truncated';end if;
 j:=public.case_followup_aftersales(current_setting('qa.case.token'),1,null,'all',current_setting('qa.case.event')::uuid);
 if j->'items'->0->>'id' is distinct from current_setting('qa.case.event') or j::text like '%PRIVATE%' then raise exception 'old customer focused case inaccessible or leaked';end if;
 h:=public.case_followup_history(current_setting('qa.case.event')::uuid,2,current_setting('qa.case.token'));
 if (h->>'count')::int<>26 or jsonb_array_length(h->'items')<>6 or h::text like '%PRIVATE%' or h::text like '%notes%' then raise exception 'customer history leaked or truncated';end if;
 if public.case_followup_history(gen_random_uuid(),1,current_setting('qa.case.token')) is not null then raise exception 'foreign history accepted';end if;
 if public.case_followup_history(current_setting('qa.case.event')::uuid,1,current_setting('qa.case.foreign_token')) is not null or (public.case_followup_aftersales(current_setting('qa.case.foreign_token'),1,current_setting('qa.case.sale')::uuid,'all')->>'count')::int<>0 or (public.case_followup_aftersales(current_setting('qa.case.foreign_token'),1,null,'all',current_setting('qa.case.event')::uuid)->>'count')::int<>0 or (public.case_followup_customer_decisions(current_setting('qa.case.foreign_token'),1)->>'count')::int<>0 then raise exception 'valid foreign customer token leaked known case';end if;
 j:=public.case_followup_customer_decisions(current_setting('qa.case.token'),1);
 if j::text like '%PRIVATE%' or j::text not like '%Proposta conferida%' then raise exception 'decision privacy failure';end if;
 if public.case_followup_aftersales(repeat('z',43),1,null,'all') is not null or public.case_followup_aftersales(null,1,null,'all') is not null then raise exception 'invalid session accepted';end if;
 -- Native cancellation and decision serialize on the same customer_requests row.
 if public.customer_manage_request(current_setting('qa.case.token'),current_setting('qa.case.request')::uuid,'cancel',null)<>'ok' then raise exception 'native cancellation failed';end if;
 perform set_config('qa.case.cancelled_request',public.customer_create_request(current_setting('qa.case.token'),'renegociacao',current_setting('qa.case.sale')::uuid,'Outra proposta QA cancelada antes da análise'),true);
 if public.customer_manage_request(current_setting('qa.case.token'),current_setting('qa.case.cancelled_request')::uuid,'cancel',null)<>'ok' then raise exception 'pending native cancellation failed';end if;
end$$;
reset role;
insert into public.customer_renegotiation_requests(request_id,sale_id,total_cents,entry_cents,installment_cents) values(current_setting('qa.case.cancelled_request')::uuid,current_setting('qa.case.sale')::uuid,10001,1000,array[3001,3000,3000]);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.case.finance'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 if public.case_followup_decide(current_setting('qa.case.request')::uuid,'proceed','PRIVATE REASON QA',10001,'Proposta conferida. Aguarde formalização.')<>'ok' then raise exception 'idempotent decision retry after close failed';end if;
 if public.case_followup_decide(current_setting('qa.case.cancelled_request')::uuid,'proceed','Não pode decidir cancelado',10001,'Mensagem não deve aparecer')<>'closed' then raise exception 'cancelled request decided';end if;
 if public.case_followup_renegotiation(current_setting('qa.case.cancelled_request')::uuid)->>'request_status'<>'cancelled' then raise exception 'cancelled request state hidden';end if;
end$$;
reset role;
-- Store cannot inherit operator notes or decision capability, even for its own sale.
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.case.owner'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 if exists(select 1 from public.case_followup_decisions) or exists(select 1 from public.case_followup_updates) then raise exception 'store RLS leaked operator notes';end if;
 if public.case_followup_aftersales(null,1,null,'all') is not null then raise exception 'store read operator panel';end if;
 begin perform public.case_followup_record(current_setting('qa.case.event')::uuid,gen_random_uuid(),'resolved','Forbidden store mutation',null);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'store wrote operator followup';end if;
end$$;
reset role;
do $$begin
 if (select to_jsonb(s) from public.sales s where id=current_setting('qa.case.sale')::uuid) is distinct from current_setting('qa.case.sale_before')::jsonb or (select jsonb_agg(to_jsonb(i) order by id) from public.installments i where sale_id=current_setting('qa.case.sale')::uuid) is distinct from current_setting('qa.case.installments_before')::jsonb or exists(select 1 from public.agreements where sale_id=current_setting('qa.case.sale')::uuid) then raise exception 'case records changed debt/agreement';end if;
 if (select count(*) from public.audit_events where event_type='case.renegotiation_decided' and details->>'request_id'=current_setting('qa.case.request'))<>1 then raise exception 'decision not audited exactly once';end if;
end$$;
select 'QA_CASE_FOLLOWUP_PASS';
