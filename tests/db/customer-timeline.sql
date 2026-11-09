-- Run in an enclosing transaction and ROLLBACK, before/after migration 138 for RED/GREEN.
select set_config('qa.timeline.owner',gen_random_uuid()::text,true);
select set_config('qa.timeline.store',gen_random_uuid()::text,true);
select set_config('qa.timeline.store2',gen_random_uuid()::text,true);
select set_config('qa.timeline.customer',gen_random_uuid()::text,true);
select set_config('qa.timeline.app',gen_random_uuid()::text,true);
select set_config('qa.timeline.sale',gen_random_uuid()::text,true);
select set_config('qa.timeline.request',gen_random_uuid()::text,true);
select set_config('qa.timeline.event',gen_random_uuid()::text,true);
select set_config('qa.timeline.token',replace(gen_random_uuid()::text,'-','')||'timeline123',true);
select set_config('qa.timeline.foreign',replace(gen_random_uuid()::text,'-','')||'timeline456',true);
select set_config('qa.timeline.expired',replace(gen_random_uuid()::text,'-','')||'timeline789',true);
insert into auth.users(id,email) values(current_setting('qa.timeline.owner')::uuid,current_setting('qa.timeline.owner')||'@example.invalid');
insert into public.stores(id,name,slug) select current_setting('qa.timeline.'||k)::uuid,'Timeline QA '||k,'timeline-'||current_setting('qa.timeline.'||k) from unnest(array['store','store2'])k;
insert into public.user_memberships(user_id,store_id,role) values(current_setting('qa.timeline.owner')::uuid,current_setting('qa.timeline.store')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values(current_setting('qa.timeline.customer')::uuid,current_setting('qa.timeline.store')::uuid,'Timeline QA','19100000138','11900000138','timeline@example.invalid',current_setting('qa.timeline.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.timeline.app')::uuid,gen_random_uuid(),current_setting('qa.timeline.store')::uuid,current_setting('qa.timeline.customer')::uuid,10000,1,10000,current_date+30,current_setting('qa.timeline.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.timeline.sale')::uuid,current_setting('qa.timeline.store')::uuid,current_setting('qa.timeline.app')::uuid,10000,0,1,10000,10000,current_setting('qa.timeline.owner')::uuid);
insert into public.customer_sessions(cpf,token_hash,expires_at,last_seen_at) values
('19100000138',encode(extensions.digest(current_setting('qa.timeline.token'),'sha256'),'hex'),now()+interval '1 day',now()-interval '1 day'),
('19100000139',encode(extensions.digest(current_setting('qa.timeline.foreign'),'sha256'),'hex'),now()+interval '1 day',now()),
('19100000138',encode(extensions.digest(current_setting('qa.timeline.expired'),'sha256'),'hex'),now()-interval '1 day',now());
insert into public.customer_requests(id,cpf,customer_name,store_id,sale_id,kind,message,created_at) values
(current_setting('qa.timeline.request')::uuid,'19100000138','Timeline QA',current_setting('qa.timeline.store')::uuid,current_setting('qa.timeline.sale')::uuid,'renegociacao','Minha proposta pública QA',now()-interval '3 days');
insert into public.customer_renegotiation_requests(request_id,sale_id,total_cents,entry_cents,installment_cents)
values(current_setting('qa.timeline.request')::uuid,current_setting('qa.timeline.sale')::uuid,10000,1000,array[9000]);
insert into public.case_followup_decisions(request_id,outcome,reason,public_message,balance_cents,created_by,created_at)
values(current_setting('qa.timeline.request')::uuid,'revise','PRIVATE DECISION QA','Mensagem pública da decisão QA',10000,current_setting('qa.timeline.owner')::uuid,now()-interval '2 days');
-- The answer trigger records the public answer and closing event. Do not also emit response/status snapshots.
update public.customer_requests set response='Resposta pública QA',responded_at=now()-interval '1 day',responded_by=current_setting('qa.timeline.owner')::uuid,status='closed' where id=current_setting('qa.timeline.request')::uuid;
insert into public.customer_request_events(request_id,actor_kind,event_type,body) values
(current_setting('qa.timeline.request')::uuid,'operator','message','PRIVATE OPERATOR MESSAGE QA'),
(current_setting('qa.timeline.request')::uuid,'system','message','PRIVATE SYSTEM MESSAGE QA'),
(current_setting('qa.timeline.request')::uuid,'customer','message','Complemento público QA');
insert into public.store_aftersale_events(id,store_id,sale_id,request_key,kind,notes,created_by,created_at)
values(current_setting('qa.timeline.event')::uuid,current_setting('qa.timeline.store')::uuid,current_setting('qa.timeline.sale')::uuid,gen_random_uuid(),'return_requested','PRIVATE STORE NOTE QA',current_setting('qa.timeline.owner')::uuid,now()-interval '2 days');
insert into public.case_followup_updates(event_id,request_key,status,notes,public_message,created_by) values
(current_setting('qa.timeline.event')::uuid,gen_random_uuid(),'in_review','PRIVATE FOLLOWUP QA','Acompanhamento público QA',current_setting('qa.timeline.owner')::uuid),
(current_setting('qa.timeline.event')::uuid,gen_random_uuid(),'in_review','PRIVATE WITHOUT PUBLIC MESSAGE QA',null,current_setting('qa.timeline.owner')::uuid);
-- 206 genuine origins, including a second store owned by the same CPF, all tied to the same timestamp.
insert into public.customer_purchase_interests(store_id,cpf,request_key,contact_name,contact_phone,description,amount_cents,entry_cents,installment_count,payment_frequency,stage,created_at)
select current_setting('qa.timeline.'||case when n=206 then 'store2' else 'store' end)::uuid,'19100000138',gen_random_uuid(),'Timeline QA','','Interesse QA '||n,10000,0,1,'monthly',case when n=206 then 'closed' else 'saved' end,now()-interval '4 days' from generate_series(1,206)n;
insert into public.customer_purchase_interests(store_id,cpf,request_key,contact_name,contact_phone,description,amount_cents,entry_cents,installment_count,payment_frequency)
values(current_setting('qa.timeline.store')::uuid,'19100000139',gen_random_uuid(),'Foreign QA','','FOREIGN INTEREST QA',10000,0,1,'monthly');
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare j jsonb; all_items jsonb:='[]'; v_page integer; total integer;begin
 if public.customer_timeline_page(repeat('z',43),1,'') is not null or public.customer_timeline_page(current_setting('qa.timeline.expired'),1,'') is not null or public.customer_timeline_page(null,1,'') is not null then raise exception 'invalid session accepted';end if;
 if public.customer_timeline_page(current_setting('qa.timeline.token'),1,'unknown') is not null then raise exception 'unknown kind accepted';end if;
 j:=public.customer_timeline_page(current_setting('qa.timeline.token'),1,'');
 total:=(j->>'count')::integer;
 -- 206 interests + request origin + answer + closure + customer message + decision + aftersale origin + public update.
 if total<>213 or jsonb_array_length(j->'items')<>25 then raise exception 'wrong count/page size: %',j;end if;
 for v_page in 1..9 loop
   j:=public.customer_timeline_page(current_setting('qa.timeline.token'),v_page,'');
   if (j->>'count')::integer<>total then raise exception 'count changes between pages';end if;
   all_items:=all_items||(j->'items');
 end loop;
 if jsonb_array_length(all_items)<>total or (select count(distinct x->>'id') from jsonb_array_elements(all_items)x)<>total then raise exception 'missing/duplicate events across pages';end if;
 if all_items::text like '%PRIVATE%' or all_items::text like '%FOREIGN%' or all_items::text like '%token%' or all_items::text like '%reason%' or all_items::text like '%notes%' or all_items::text like '%cpf%' then raise exception 'private data leaked';end if;
 if (select count(*) from jsonb_array_elements(all_items)x where x->>'message'='Resposta pública QA')<>1 or (select count(*) from jsonb_array_elements(all_items)x where x->>'message'='Minha proposta pública QA')<>1 then raise exception 'origin/answer duplicated';end if;
 if not exists(select 1 from jsonb_array_elements(all_items)x where x->>'message'='Mensagem pública da decisão QA') or not exists(select 1 from jsonb_array_elements(all_items)x where x->>'message'='Complemento público QA') then raise exception 'public messages absent';end if;
 if exists(select 1 from (select x,lag(x) over(order by ord) prev from jsonb_array_elements(all_items) with ordinality t(x,ord))s where (x->>'created_at')::timestamptz>(prev->>'created_at')::timestamptz or ((x->>'created_at')::timestamptz=(prev->>'created_at')::timestamptz and x->>'id'>prev->>'id')) then raise exception 'unstable chronological order';end if;
 j:=public.customer_timeline_page(current_setting('qa.timeline.token'),9,'interesse');
 if (j->>'count')::integer<>206 or jsonb_array_length(j->'items')<>6 or j->'items'<>public.customer_timeline_page(current_setting('qa.timeline.token'),9,'interesse')->'items' then raise exception 'old interests truncated/unstable';end if;
 if (public.customer_timeline_page(current_setting('qa.timeline.token'),1,'renegociacao')->>'count')::integer<>5 then raise exception 'renegotiation origins duplicated or public events missing';end if;
 if (public.customer_timeline_page(current_setting('qa.timeline.token'),1,'pos_venda')->>'count')::integer<>2 then raise exception 'private-only followup emitted';end if;
 j:=public.customer_timeline_page(current_setting('qa.timeline.foreign'),1,'');
 if (j->>'count')::integer<>1 or j::text not like '%FOREIGN INTEREST QA%' then raise exception 'foreign token accessed another customer';end if;
 if jsonb_array_length(public.customer_timeline_page(current_setting('qa.timeline.token'),1000000,'')->'items')<>0 then raise exception 'out-of-range page failed';end if;
 if public.customer_timeline_page(current_setting('qa.timeline.token'),0,'')->'items'<>public.customer_timeline_page(current_setting('qa.timeline.token'),1,'')->'items' then raise exception 'page normalization failed';end if;
end$$;
reset role;
do $$begin
 if (select provolatile from pg_proc where oid='public.customer_timeline_page(text,integer,text)'::regprocedure)<>'v' then raise exception 'RPC must be volatile for native session refresh';end if;
 if (select last_seen_at from public.customer_sessions where token_hash=encode(extensions.digest(current_setting('qa.timeline.token'),'sha256'),'hex'))<now()-interval '1 minute' then raise exception 'session refresh failed';end if;
end$$;
