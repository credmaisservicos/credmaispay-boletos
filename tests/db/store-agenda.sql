-- Execute in an enclosing BEGIN, then ROLLBACK. Never persist these synthetic fixtures.
select set_config('qa.ag.store',gen_random_uuid()::text,true);
select set_config('qa.ag.other_store',gen_random_uuid()::text,true);
select set_config('qa.ag.admin',gen_random_uuid()::text,true);
select set_config('qa.ag.other_admin',gen_random_uuid()::text,true);
select set_config('qa.ag.seller',gen_random_uuid()::text,true);
select set_config('qa.ag.cashier',gen_random_uuid()::text,true);
select set_config('qa.ag.customer',gen_random_uuid()::text,true);
select set_config('qa.ag.own_customer',gen_random_uuid()::text,true);
insert into auth.users(id,email) select current_setting('qa.ag.'||k)::uuid,current_setting('qa.ag.'||k)||'@example.invalid' from unnest(array['admin','other_admin','seller','cashier']) k;
insert into public.stores(id,name,slug,staff_sees_own_only) values
 (current_setting('qa.ag.store')::uuid,'Agenda QA','qa-ag-'||current_setting('qa.ag.store'),true),
 (current_setting('qa.ag.other_store')::uuid,'Agenda QA B','qa-ag-'||current_setting('qa.ag.other_store'),true);
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
 (current_setting('qa.ag.admin')::uuid,current_setting('qa.ag.store')::uuid,'store_admin',null),
 (current_setting('qa.ag.other_admin')::uuid,current_setting('qa.ag.other_store')::uuid,'store_admin',null),
 (current_setting('qa.ag.seller')::uuid,current_setting('qa.ag.store')::uuid,'store_staff','vendedor'),
 (current_setting('qa.ag.cashier')::uuid,current_setting('qa.ag.store')::uuid,'store_staff','caixa');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
 (current_setting('qa.ag.customer')::uuid,current_setting('qa.ag.store')::uuid,'Agenda admin customer','19100000001','11900000001','agenda-admin@example.invalid',current_setting('qa.ag.admin')::uuid),
 (current_setting('qa.ag.own_customer')::uuid,current_setting('qa.ag.store')::uuid,'Agenda seller customer','19100000002','11900000002','agenda-seller@example.invalid',current_setting('qa.ag.seller')::uuid);
insert into public.store_quotations(store_id,customer_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,next_contact_on,created_by)
select current_setting('qa.ag.store')::uuid,current_setting('qa.ag.customer')::uuid,gen_random_uuid(),'Agenda bulk '||n,10000,0,1,'monthly',(now() at time zone 'America/Sao_Paulo')::date+7,(now() at time zone 'America/Sao_Paulo')::date,current_setting('qa.ag.admin')::uuid from generate_series(1,225)n;
-- Two seller-authored quotations: CRM denies the foreign customer despite authorship.
insert into public.store_quotations(store_id,customer_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,next_contact_on,created_by)
select current_setting('qa.ag.store')::uuid,current_setting('qa.ag.'||c)::uuid,gen_random_uuid(),'Agenda seller '||c,10000,0,1,'monthly',(now() at time zone 'America/Sao_Paulo')::date-1,null,current_setting('qa.ag.seller')::uuid from unnest(array['customer','own_customer'])c;
insert into public.customer_purchase_interests(store_id,cpf,request_key,contact_name,contact_phone,description,amount_cents,entry_cents,installment_count,payment_frequency)
select current_setting('qa.ag.store')::uuid,cpf,gen_random_uuid(),full_name,'11900000001','Agenda interest',10000,0,1,'monthly' from public.customers where id in(current_setting('qa.ag.customer')::uuid,current_setting('qa.ag.own_customer')::uuid);
select set_config('qa.ag.sale',gen_random_uuid()::text,true);
select set_config('qa.ag.app',gen_random_uuid()::text,true);
insert into public.applications(id,store_id,customer_id,request_key,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by)
values(current_setting('qa.ag.app')::uuid,current_setting('qa.ag.store')::uuid,current_setting('qa.ag.customer')::uuid,gen_random_uuid(),10000,1,10000,current_date+30,current_setting('qa.ag.admin')::uuid);
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.ag.sale')::uuid,current_setting('qa.ag.store')::uuid,current_setting('qa.ag.app')::uuid,10000,0,1,10000,10000,current_setting('qa.ag.admin')::uuid);
insert into public.store_aftersale_events(store_id,sale_id,request_key,kind,scheduled_on,notes,created_by,created_at)
select current_setting('qa.ag.store')::uuid,current_setting('qa.ag.sale')::uuid,gen_random_uuid(),kind,case when kind='delivery_scheduled' then current_date+2 end,'Agenda history',current_setting('qa.ag.admin')::uuid,now()+n*interval '1 second' from (values(1,'delivery_scheduled'),(2,'delivered'),(3,'exchange_requested'))e(n,kind);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;q jsonb;begin
 p:=public.store_agenda_page(9,'Agenda bulk','quotation_contact','today');
 if (p->>'count')::int<>225 or jsonb_array_length(p->'items')<>25 then raise exception 'agenda pagination truncated >200: %',p;end if;
 q:=public.store_agenda_page(10,'Agenda bulk','quotation_contact','today');
 if (q->>'count')::int<>225 or jsonb_array_length(q->'items')<>0 then raise exception 'agenda last page incorrect';end if;
 q:=public.store_agenda_page(8,'Agenda bulk','quotation_contact','today');
 if exists(select 1 from jsonb_array_elements(p->'items') a join jsonb_array_elements(q->'items') b on a->>'id'=b->>'id') then raise exception 'agenda page boundaries duplicated rows';end if;
 p:=public.store_agenda_page(1,'','','open');
 if (p->>'count')::int<>455 then raise exception 'agenda union duplicated or lost sources: %',p;end if;
 if (public.store_agenda_page(1,'','quotation_expiry','overdue')->>'count')::int<>2 then raise exception 'Brasilia overdue invalid';end if;
 if (public.store_agenda_page(1,'','quotation_expiry','upcoming')->>'count')::int<>225 then raise exception 'upcoming invalid';end if;
 if (public.store_agenda_page(1,'','interest','undated')->>'count')::int<>2 then raise exception 'interest invented due date';end if;
 p:=public.store_agenda_page(1,'','aftersale','open');
 if (p->>'count')::int<>1 or p->'items'->0->>'status'<>'exchange_requested' or p->'items'->0->>'due_on' is not null then raise exception 'aftersale latest state/date invalid: %',p;end if;
 if public.store_agenda_page(1,'','aftersale','open')<>p then raise exception 'agenda refresh changed source';end if;
 begin perform public.store_agenda_page(0);raise exception 'invalid page accepted';exception when invalid_parameter_value then null;end;
 begin perform public.store_agenda_page(1,'','','bogus');raise exception 'invalid period accepted';exception when invalid_parameter_value then null;end;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.store_agenda_page();
 if (p->>'count')::int<>2 then raise exception 'seller CRM/authorship/application isolation failed: %',p;end if;
end $$;
reset role;
-- Authorship is independent of CRM: revoke quote authorship while retaining the seller's customer.
update public.store_quotations set created_by=current_setting('qa.ag.admin')::uuid where customer_id=current_setting('qa.ag.own_customer')::uuid;
set local role authenticated;
do $$begin if (public.store_agenda_page()->>'count')::int<>1 then raise exception 'seller saw another author quote in own CRM';end if;end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.other_admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin if (public.store_agenda_page()->>'count')::int<>0 then raise exception 'foreign store agenda leaked';end if;end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.cashier'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin begin perform public.store_agenda_page();raise exception 'cashier read agenda';exception when insufficient_privilege then null;end;end $$;
reset role;
-- Operator completion lives in case_followup_updates, without mutating the store's event.
select set_config('qa.ag.operator',gen_random_uuid()::text,true);
select set_config('qa.ag.event',(select id::text from public.store_aftersale_events where sale_id=current_setting('qa.ag.sale')::uuid order by created_at desc,id desc limit 1),true);
insert into auth.users(id,email) values(current_setting('qa.ag.operator')::uuid,current_setting('qa.ag.operator')||'@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.ag.operator')::uuid,'operator','admin');
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 if public.case_followup_record(current_setting('qa.ag.event')::uuid,gen_random_uuid(),'resolved','PRIVATE AGENDA OPERATOR NOTE','Atendimento concluído.')<>'ok' then raise exception 'operator resolution fixture failed';end if;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 if (public.store_agenda_page(1,'','aftersale')->>'count')::int<>0 then raise exception 'operator-resolved aftersale remained in agenda';end if;
end $$;
reset role;
-- Only the latest update's status is public to the agenda, never either message field.
insert into public.case_followup_updates(event_id,request_key,status,notes,public_message,created_by,created_at)
values(current_setting('qa.ag.event')::uuid,gen_random_uuid(),'in_review','PRIVATE AGENDA OPERATOR NOTE','PUBLIC MESSAGE NOT IN AGENDA',current_setting('qa.ag.operator')::uuid,now()+interval '1 second');
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.store_agenda_page(1,'','aftersale');
 if (p->>'count')::int<>1 or p->'items'->0->>'status'<>'in_review' then raise exception 'latest operator status missing from agenda';end if;
 if p::text like '%PRIVATE AGENDA%' or p::text like '%PUBLIC MESSAGE NOT IN AGENDA%' or p->'items'->0 ? 'notes' or p->'items'->0 ? 'public_message' then raise exception 'operator notes/messages leaked to agenda';end if;
end $$;
reset role;
-- Native completion, not a new agenda state, removes the pending follow-up.
insert into public.store_aftersale_events(store_id,sale_id,request_key,kind,notes,created_by,created_at) values(current_setting('qa.ag.store')::uuid,current_setting('qa.ag.sale')::uuid,gen_random_uuid(),'resolved','Agenda resolved',current_setting('qa.ag.admin')::uuid,now()+interval '10 seconds');
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin if (public.store_agenda_page(1,'','aftersale')->>'count')::int<>0 then raise exception 'resolved aftersale remained open';end if;end $$;
reset role;
select 'QA_STORE_AGENDA: >200 pagination, exact union counts, native latest event, dates, undated, tenant, CRM, author and cashier gates passed';
