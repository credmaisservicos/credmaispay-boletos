-- Run in the integrator's enclosing transaction, then ROLLBACK. Synthetic rows only.
select set_config('qa.sm.store_a',gen_random_uuid()::text,true);
select set_config('qa.sm.store_b',gen_random_uuid()::text,true);
select set_config('qa.sm.user_a',gen_random_uuid()::text,true);
select set_config('qa.sm.user_b',gen_random_uuid()::text,true);
select set_config('qa.sm.cashier',gen_random_uuid()::text,true);
select set_config('qa.sm.operator',gen_random_uuid()::text,true);
select set_config('qa.sm.customer_a',gen_random_uuid()::text,true);
select set_config('qa.sm.customer_b',gen_random_uuid()::text,true);
select set_config('qa.sm.token_a',replace(gen_random_uuid()::text,'-','') || left(replace(gen_random_uuid()::text,'-',''),11),true);
select set_config('qa.sm.token_b',replace(gen_random_uuid()::text,'-','') || left(replace(gen_random_uuid()::text,'-',''),11),true);
select set_config('qa.sm.token_x',replace(gen_random_uuid()::text,'-','') || left(replace(gen_random_uuid()::text,'-',''),11),true);
insert into auth.users(id,email) values
 (current_setting('qa.sm.user_a')::uuid,'qa-sm-a-'||current_setting('qa.sm.user_a')||'@example.invalid'),
 (current_setting('qa.sm.user_b')::uuid,'qa-sm-b-'||current_setting('qa.sm.user_b')||'@example.invalid'),
 (current_setting('qa.sm.cashier')::uuid,'qa-sm-c-'||current_setting('qa.sm.cashier')||'@example.invalid'),
 (current_setting('qa.sm.operator')::uuid,'qa-sm-op-'||current_setting('qa.sm.operator')||'@example.invalid');
insert into public.stores(id,name,slug) values
 (current_setting('qa.sm.store_a')::uuid,'Store modules QA A','qa-sm-'||current_setting('qa.sm.store_a')),
 (current_setting('qa.sm.store_b')::uuid,'Store modules QA B','qa-sm-'||current_setting('qa.sm.store_b'));
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
 (current_setting('qa.sm.user_a')::uuid,current_setting('qa.sm.store_a')::uuid,'store_admin',null),
 (current_setting('qa.sm.user_b')::uuid,current_setting('qa.sm.store_b')::uuid,'store_admin',null),
 (current_setting('qa.sm.cashier')::uuid,current_setting('qa.sm.store_a')::uuid,'store_staff','caixa');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.sm.operator')::uuid,'operator','admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
 (current_setting('qa.sm.customer_a')::uuid,current_setting('qa.sm.store_a')::uuid,'Synthetic customer A','19000000001','11900000001','sm-a@example.invalid',current_setting('qa.sm.user_a')::uuid),
 (current_setting('qa.sm.customer_b')::uuid,current_setting('qa.sm.store_b')::uuid,'Synthetic customer B','19000000002','11900000002','sm-b@example.invalid',current_setting('qa.sm.user_b')::uuid);
insert into public.customer_sessions(cpf,token_hash) values
 ('19000000001',encode(extensions.digest(current_setting('qa.sm.token_a'),'sha256'),'hex')),
 ('19000000002',encode(extensions.digest(current_setting('qa.sm.token_b'),'sha256'),'hex'));
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',current_setting('qa.sm.user_a'))::text,true);
set local role authenticated;
do $$declare q uuid;a uuid;b uuid;denied boolean:=false;begin
 q:=public.store_save_quotation(null,gen_random_uuid(),current_setting('qa.sm.customer_a')::uuid,'Synthetic quotation',100001,1,3,'monthly',current_date+7,current_date+1,'open');
 perform set_config('qa.sm.quote',q::text,true);
 a:=public.store_convert_quotation(q); b:=public.store_convert_quotation(q);
 if a is null or a<>b then raise exception 'quotation conversion duplicated native draft';end if;
 perform set_config('qa.sm.app',a::text,true);
 if not exists(select 1 from public.applications where id=a and status='draft' and consent_at is null and proposed_sale_amount_cents=100001) then raise exception 'conversion copied approval/consent or changed amount';end if;
 begin perform public.store_save_quotation(null,gen_random_uuid(),current_setting('qa.sm.customer_b')::uuid,'Foreign customer',1000,0,1,'monthly',current_date+1,null,'open'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'foreign customer accepted';end if;
 denied:=false;
 begin perform public.store_save_quotation(null,gen_random_uuid(),current_setting('qa.sm.customer_a')::uuid,'Expired quotation',1000,0,1,'monthly',(now() at time zone 'America/Sao_Paulo')::date-1,null,'open'); exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'expired quotation accepted';end if;
 denied:=false;
 begin perform public.store_save_quotation(null,gen_random_uuid(),current_setting('qa.sm.customer_a')::uuid,'Negative quotation',-1,0,1,'monthly',current_date+1,null,'open'); exception when check_violation then denied:=true;end;
 if not denied then raise exception 'negative money accepted';end if;
end$$;
reset role;
-- A native sale fixture for the immutable operational history; no provider calls.
select set_config('qa.sm.sale',gen_random_uuid()::text,true);
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
 values(current_setting('qa.sm.sale')::uuid,current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.app')::uuid,100001,1,3,33334,100000,current_setting('qa.sm.user_a')::uuid);
set local role authenticated;
do $$declare a uuid;b uuid;k uuid:=gen_random_uuid();begin
 a:=public.store_add_aftersale_event(current_setting('qa.sm.sale')::uuid,k,'delivery_scheduled',current_date+1,'Scheduled synthetic delivery');
 b:=public.store_add_aftersale_event(current_setting('qa.sm.sale')::uuid,k,'delivery_scheduled',current_date+1,'Scheduled synthetic delivery');
 if a<>b then raise exception 'aftersale retry duplicated event';end if;
 perform public.store_add_aftersale_event(current_setting('qa.sm.sale')::uuid,gen_random_uuid(),'return_requested',null,'Return requested, financial review required');
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',current_setting('qa.sm.user_b'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 if exists(select 1 from public.store_quotations where id=current_setting('qa.sm.quote')::uuid) then raise exception 'foreign quotation visible through RLS';end if;
 if exists(select 1 from public.store_aftersale_events where sale_id=current_setting('qa.sm.sale')::uuid) then raise exception 'foreign aftersale visible through RLS';end if;
 begin perform public.store_convert_quotation(current_setting('qa.sm.quote')::uuid); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'foreign conversion allowed';end if;
 denied:=false;
 begin perform public.store_add_aftersale_event(current_setting('qa.sm.sale')::uuid,gen_random_uuid(),'resolved',null,'Foreign mutation'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'foreign aftersale mutation allowed';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.cashier'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 if exists(select 1 from public.store_quotations where id=current_setting('qa.sm.quote')::uuid) then raise exception 'cashier read selling module';end if;
 begin perform public.store_convert_quotation(current_setting('qa.sm.quote')::uuid); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'cashier converted quotation';end if;
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare a uuid;b uuid;k uuid:=gen_random_uuid();denied boolean:=false;begin
 a:=public.customer_save_interest(current_setting('qa.sm.token_a'),current_setting('qa.sm.store_a')::uuid,k,'Next synthetic purchase',120001,1,3,'monthly','Synthetic contact','11900000001',true);
 b:=public.customer_save_interest(current_setting('qa.sm.token_a'),current_setting('qa.sm.store_a')::uuid,k,'Next synthetic purchase',120001,1,3,'monthly','Synthetic contact','11900000001',true);
 if a is null or a<>b then raise exception 'customer retry duplicated interest';end if;
 if public.customer_save_interest(current_setting('qa.sm.token_a'),current_setting('qa.sm.store_a')::uuid,gen_random_uuid(),'Next synthetic purchase',120001,1,3,'monthly','Synthetic contact','11900000001',true)<>a then raise exception 'same active intention duplicated';end if;
 perform set_config('qa.sm.interest',a::text,true);
 if jsonb_array_length(public.customer_interests_list(current_setting('qa.sm.token_b')))<>0 then raise exception 'other customer saw interest';end if;
 if public.customer_cancel_interest(current_setting('qa.sm.token_b'),a) then raise exception 'other customer cancelled interest';end if;
 begin perform public.customer_save_interest(current_setting('qa.sm.token_x'),current_setting('qa.sm.store_a')::uuid,k,'Invalid token',1000,0,1,'monthly','Synthetic contact','11900000001',true); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'invalid token created interest';end if;
 denied:=false;
 begin perform public.customer_save_interest(current_setting('qa.sm.token_a'),current_setting('qa.sm.store_a')::uuid,gen_random_uuid(),'No consent',1000,0,1,'monthly','Synthetic contact','11900000001',false); exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'missing contact consent accepted';end if;
 b:=public.customer_save_interest(current_setting('qa.sm.token_b'),current_setting('qa.sm.store_a')::uuid,gen_random_uuid(),'Customer without local registration',1000,0,1,'monthly','Customer informed name','11900000002',true);
 perform set_config('qa.sm.new_customer_interest',b::text,true);
 for n in 1..19 loop
   perform public.customer_save_interest(current_setting('qa.sm.token_a'),current_setting('qa.sm.store_a')::uuid,gen_random_uuid(),'Quota fixture '||n,1000+n,0,1,'monthly','Synthetic contact','11900000001',true);
 end loop;
 denied:=false;
 begin perform public.customer_save_interest(current_setting('qa.sm.token_a'),current_setting('qa.sm.store_a')::uuid,gen_random_uuid(),'Quota exceeded',2000,0,1,'monthly','Synthetic contact','11900000001',true); exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'interest quota bypassed';end if;
 if public.customer_save_interest(current_setting('qa.sm.token_a'),current_setting('qa.sm.store_a')::uuid,k,'Next synthetic purchase',120001,1,3,'monthly','Synthetic contact','11900000001',true)<>a then raise exception 'quota blocked an existing retry';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',current_setting('qa.sm.user_b'))::text,true);
set local role authenticated;
do $$begin
 if jsonb_array_length(public.store_interests_list())<>0 then raise exception 'other store read customer contacts';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',current_setting('qa.sm.user_a'))::text,true);
set local role authenticated;
do $$declare q uuid;begin
 if not exists(select 1 from jsonb_array_elements(public.store_interests_list()) x where x->>'id'=current_setting('qa.sm.interest') and x->>'customer_id'=current_setting('qa.sm.customer_a')) then raise exception 'own store did not receive native customer lead';end if;
 if not exists(select 1 from jsonb_array_elements(public.store_interests_list()) x where x->>'id'=current_setting('qa.sm.new_customer_interest') and x->>'customer_id' is null and x->>'contact_name'='Customer informed name' and x->>'contact_phone'='11900000002' and not (x ? 'cpf')) then raise exception 'new customer lead lacks consented contact or leaked CPF';end if;
 q:=public.store_save_quotation(null,gen_random_uuid(),current_setting('qa.sm.customer_a')::uuid,'Next synthetic purchase',120001,1,3,'monthly',current_date+7,null,'open',current_setting('qa.sm.interest')::uuid);
 perform set_config('qa.sm.interest_quote',q::text,true);
end$$;
reset role;
set local role anon;
do $$begin if not public.customer_cancel_interest(current_setting('qa.sm.token_a'),current_setting('qa.sm.interest')::uuid) then raise exception 'owner cannot cancel interest';end if;end$$;
reset role;
set local role authenticated;
do $$declare denied boolean:=false;begin
 begin perform public.store_convert_quotation(current_setting('qa.sm.interest_quote')::uuid);exception when object_not_in_prerequisite_state then denied:=true;end;
 if not denied then raise exception 'cancelled customer intention converted';end if;
end$$;
reset role;
do $$begin
 if not exists(select 1 from public.sales where id=current_setting('qa.sm.sale')::uuid and status='active' and sale_amount_cents=100001 and total_installments_cents=100000) then raise exception 'aftersales changed financial debt';end if;
 if (select count(*) from public.store_aftersale_events where sale_id=current_setting('qa.sm.sale')::uuid)<>2 then raise exception 'history lost or duplicated';end if;
 if exists(select 1 from public.application_decisions where application_id=current_setting('qa.sm.app')::uuid) then raise exception 'quotation created credit decision';end if;
end$$;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare v_export jsonb;begin
 v_export:=public.customer_self_export(current_setting('qa.sm.token_b'));
 if jsonb_array_length(v_export->'purchase_interests')<>1 or not exists(select 1 from jsonb_array_elements(v_export->'purchase_interests') x where x->>'id'=current_setting('qa.sm.new_customer_interest')) then raise exception 'self export missing own interest or leaking another CPF';end if;
 if public.customer_self_export(current_setting('qa.sm.token_x')) is not null then raise exception 'invalid token exported data';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.sm.operator'))::text,true);
set local role authenticated;
do $$begin
 if public.anonymize_customer('19000000002',null)<>'ok' then raise exception 'native anonymization failed';end if;
end$$;
reset role;
do $$begin
 if not exists(select 1 from public.customer_purchase_interests where id=current_setting('qa.sm.new_customer_interest')::uuid and contact_name='Titular anonimizado' and contact_phone='' and description='[anonimizado]' and stage='closed') then raise exception 'new contact snapshot survived authorized anonymization';end if;
 if not exists(select 1 from public.customer_purchase_interests where id=current_setting('qa.sm.interest')::uuid and contact_name='Synthetic contact' and contact_phone='11900000001') then raise exception 'anonymization touched another CPF';end if;
end$$;
select 'QA_STORE_MODULES: native auth, RLS, cashier denial, money/date validation, idempotency, append-only events, token identity, consented lead, quota, cancellation and privacy passed';
