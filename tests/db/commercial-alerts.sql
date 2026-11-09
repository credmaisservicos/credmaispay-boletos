-- Run inside a transaction after migration 131; all synthetic fixtures must be rolled back.
select set_config('qa.ca.coord',gen_random_uuid()::text,true);
select set_config('qa.ca.other',gen_random_uuid()::text,true);
select set_config('qa.ca.seller',gen_random_uuid()::text,true);
select set_config('qa.ca.store',gen_random_uuid()::text,true);
select set_config('qa.ca.customer',gen_random_uuid()::text,true);
select set_config('qa.ca.app',gen_random_uuid()::text,true);
select set_config('qa.ca.sale',gen_random_uuid()::text,true);
select set_config('qa.ca.token',replace(gen_random_uuid()::text,'-','')||'qa123456789',true);
insert into auth.users(id,email) values(current_setting('qa.ca.coord')::uuid,current_setting('qa.ca.coord')||'@example.invalid'),(current_setting('qa.ca.other')::uuid,current_setting('qa.ca.other')||'@example.invalid'),(current_setting('qa.ca.seller')::uuid,current_setting('qa.ca.seller')||'@example.invalid');
insert into public.user_memberships(user_id,role) values(current_setting('qa.ca.coord')::uuid,'field_agent'),(current_setting('qa.ca.other')::uuid,'field_agent'),(current_setting('qa.ca.seller')::uuid,'field_agent');
insert into public.field_agents(user_id,kind,full_name) values(current_setting('qa.ca.coord')::uuid,'coordinator','Coordinator Modules QA'),(current_setting('qa.ca.other')::uuid,'coordinator','Other Modules QA');
insert into public.field_agents(user_id,kind,coordinator_id,full_name) values(current_setting('qa.ca.seller')::uuid,'seller',current_setting('qa.ca.coord')::uuid,'Seller Modules QA');
insert into public.stores(id,name,slug) values(current_setting('qa.ca.store')::uuid,'Customer Field Modules QA','qa-cf-'||current_setting('qa.ca.store'));

-- More than the old 200-row cap; stable ordering includes id when dates tie.
insert into public.field_opportunities(team_id,owner_id,full_name,phone,store_slug,interest,stage,return_on)
select current_setting('qa.ca.coord')::uuid,current_setting('qa.ca.seller')::uuid,'Page QA '||lpad(n::text,3,'0'),'11999999999','qa-cf-'||current_setting('qa.ca.store'),'Geladeira','new',(now() at time zone 'America/Sao_Paulo')::date from generate_series(1,225) n;
select set_config('qa.ca.opp',(select id::text from public.field_opportunities where full_name='Page QA 225' and team_id=current_setting('qa.ca.coord')::uuid),true);
insert into public.field_contact_events(opportunity_id,actor_id,kind,result,created_at) select current_setting('qa.ca.opp')::uuid,current_setting('qa.ca.seller')::uuid,'visit','Visita QA '||n,now()-n*interval '1 minute' from generate_series(1,46) n;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ca.seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb; f jsonb; begin
 p:=public.field_commercial_page(date_trunc('month',current_date)::date,9,'','','','',null,false,null,1);
 if (p->>'count')::int<>225 or jsonb_array_length(p->'opportunities')<>25 then raise exception 'page beyond 200 unavailable: %',p;end if;
 if (p->'alerts'->>'today')::int<>225 or (p->'alerts'->>'uncontacted')::int<>224 then raise exception 'alert count truncated';end if;
 f:=public.field_commercial_page(date_trunc('month',current_date)::date,1,'Page QA 225','','','',null,false,current_setting('qa.ca.opp')::uuid,3);
 if (f->>'count')::int<>1 or (f->>'history_count')::int<>46 or jsonb_array_length(f->'history')<>6 then raise exception 'search or focused history truncated';end if;
 if not exists(select 1 from jsonb_array_elements(f->'goals') g where g->>'seller_id'=current_setting('qa.ca.seller') and (g->>'actual_visits')::int=46) then raise exception 'goals limited by list page';end if;
end $$;
reset role;
update public.field_agents set coordinator_id=current_setting('qa.ca.other')::uuid where user_id=current_setting('qa.ca.seller')::uuid;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ca.seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.field_commercial_page(date_trunc('month',current_date)::date,1,'','','','',null,false,current_setting('qa.ca.opp')::uuid,1);
 if (p->>'count')::int<>0 or p->'focused'<>'null'::jsonb or (p->'alerts'->>'today')::int<>0 or (p->'alerts'->>'uncontacted')::int<>0 then raise exception 'seller inherited original team alerts';end if;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ca.other'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.field_commercial_page(date_trunc('month',current_date)::date,1,'','','','',null,false,current_setting('qa.ca.opp')::uuid,1);
 if (p->>'count')::int<>0 or (p->'alerts'->>'today')::int<>0 then raise exception 'new team inherited old alerts';end if;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ca.coord'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.field_commercial_page(date_trunc('month',current_date)::date,1,'','','','',null,false,null,1);
 if (p->>'count')::int<>225 or not exists(select 1 from jsonb_array_elements(p->'goals') g where g->>'seller_id'=current_setting('qa.ca.seller') and (g->>'actual_visits')::int=46) then raise exception 'original team lost snapshot goals';end if;
end $$;
reset role;
select 'QA_COMMERCIAL_ALERTS: database pagination >200, focused history, full goals, native JWT and transfer isolation passed';

-- Run in the integrator's enclosing transaction, then ROLLBACK. Synthetic rows only.
select set_config('qa.cas.store_a',gen_random_uuid()::text,true);
select set_config('qa.cas.store_b',gen_random_uuid()::text,true);
select set_config('qa.cas.user_a',gen_random_uuid()::text,true);
select set_config('qa.cas.user_b',gen_random_uuid()::text,true);
select set_config('qa.cas.cashier',gen_random_uuid()::text,true);
select set_config('qa.cas.operator',gen_random_uuid()::text,true);
select set_config('qa.cas.customer_a',gen_random_uuid()::text,true);
select set_config('qa.cas.customer_b',gen_random_uuid()::text,true);
insert into auth.users(id,email) values
 (current_setting('qa.cas.user_a')::uuid,'qa-sm-a-'||current_setting('qa.cas.user_a')||'@example.invalid'),
 (current_setting('qa.cas.user_b')::uuid,'qa-sm-b-'||current_setting('qa.cas.user_b')||'@example.invalid'),
 (current_setting('qa.cas.cashier')::uuid,'qa-sm-c-'||current_setting('qa.cas.cashier')||'@example.invalid'),
 (current_setting('qa.cas.operator')::uuid,'qa-sm-op-'||current_setting('qa.cas.operator')||'@example.invalid');
insert into public.stores(id,name,slug) values
 (current_setting('qa.cas.store_a')::uuid,'Store modules QA A','qa-sm-'||current_setting('qa.cas.store_a')),
 (current_setting('qa.cas.store_b')::uuid,'Store modules QA B','qa-sm-'||current_setting('qa.cas.store_b'));
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
 (current_setting('qa.cas.user_a')::uuid,current_setting('qa.cas.store_a')::uuid,'store_admin',null),
 (current_setting('qa.cas.user_b')::uuid,current_setting('qa.cas.store_b')::uuid,'store_admin',null),
 (current_setting('qa.cas.cashier')::uuid,current_setting('qa.cas.store_a')::uuid,'store_staff','caixa');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.cas.operator')::uuid,'operator','admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
 (current_setting('qa.cas.customer_a')::uuid,current_setting('qa.cas.store_a')::uuid,'Synthetic customer A','19000000001','11900000001','sm-a@example.invalid',current_setting('qa.cas.user_a')::uuid),
 (current_setting('qa.cas.customer_b')::uuid,current_setting('qa.cas.store_b')::uuid,'Synthetic customer B','19000000002','11900000002','sm-b@example.invalid',current_setting('qa.cas.user_b')::uuid);

insert into public.store_quotations(store_id,customer_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,next_contact_on,created_by)
values(current_setting('qa.cas.store_a')::uuid,current_setting('qa.cas.customer_a')::uuid,gen_random_uuid(),'Expired QA quote',10000,0,1,'monthly',(now() at time zone 'America/Sao_Paulo')::date-1,(now() at time zone 'America/Sao_Paulo')::date-1,current_setting('qa.cas.user_a')::uuid);
insert into public.customer_purchase_interests(store_id,cpf,request_key,contact_name,contact_phone,description,amount_cents,entry_cents,installment_count,payment_frequency)
values(current_setting('qa.cas.store_a')::uuid,'19000000001',gen_random_uuid(),'Alert QA lead','11999999999','Alert QA interest',10000,0,1,'monthly');
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cas.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare a jsonb;begin
 a:=public.store_commercial_alerts();
 if (a->>'expired_quotes')::int<>1 or (a->>'overdue_contacts')::int<>1 or (a->>'new_leads')::int<>1 or (a->>'total')::int<>2 then raise exception 'alert categories double counted or missing: %',a;end if;
 if public.store_commercial_alerts()<>a then raise exception 'refresh changed alerts';end if;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cas.user_b'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin if (public.store_commercial_alerts()->>'total')::int<>0 then raise exception 'foreign store alerts leaked';end if;end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cas.cashier'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 begin perform public.store_commercial_alerts();exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'cashier read selling alerts';end if;
end $$;
reset role;
select 'QA_COMMERCIAL_STORE_ALERTS: exact distinct counts, read idempotency, store isolation and cashier denied passed';

-- Selling permission never overrides the store's own-authorship visibility setting.
select set_config('qa.cas.seller',gen_random_uuid()::text,true);
select set_config('qa.cas.own_customer',gen_random_uuid()::text,true);
insert into auth.users(id,email) values(current_setting('qa.cas.seller')::uuid,current_setting('qa.cas.seller')||'@example.invalid');
insert into public.user_memberships(user_id,store_id,role,staff_profile) values(current_setting('qa.cas.seller')::uuid,current_setting('qa.cas.store_a')::uuid,'store_staff','vendedor');
update public.stores set staff_sees_own_only=true where id=current_setting('qa.cas.store_a')::uuid;
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values(current_setting('qa.cas.own_customer')::uuid,current_setting('qa.cas.store_a')::uuid,'Own seller customer QA','19000000003','11900000003','seller-qa@example.invalid',current_setting('qa.cas.seller')::uuid);
insert into public.store_quotations(store_id,customer_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,created_by)
select current_setting('qa.cas.store_a')::uuid,current_setting('qa.cas.own_customer')::uuid,gen_random_uuid(),'Own-only quote QA '||n,10000,0,1,'monthly',(now() at time zone 'America/Sao_Paulo')::date-1,case when n=1 then current_setting('qa.cas.seller')::uuid else current_setting('qa.cas.user_a')::uuid end from generate_series(1,2) n;
insert into public.customer_purchase_interests(store_id,cpf,request_key,contact_name,contact_phone,description,amount_cents,entry_cents,installment_count,payment_frequency)
values(current_setting('qa.cas.store_a')::uuid,'19000000003',gen_random_uuid(),'Own seller customer QA','11900000003','Own seller interest QA',10000,0,1,'monthly');
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cas.seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare a jsonb;begin
 a:=public.store_commercial_alerts();
 if (a->>'expired_quotes')::int<>1 or (a->>'new_leads')::int<>1 or (a->>'total')::int<>2 then raise exception 'seller authorship/CRM alert isolation failed: %',a;end if;
end $$;
reset role;
insert into public.operator_prospects(name,contact,owner_id,stage,next_contact_on,created_by,updated_by) values('Commercial return QA','qa@example.invalid',current_setting('qa.cas.operator')::uuid,'new',(now() at time zone 'America/Sao_Paulo')::date,current_setting('qa.cas.operator')::uuid,current_setting('qa.cas.operator')::uuid);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cas.cashier'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin if exists(select 1 from public.operator_prospects) then raise exception 'commercial inbox leaked to store profile';end if;end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cas.operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin if not exists(select 1 from public.operator_prospects where name='Commercial return QA') then raise exception 'admin commercial inbox unavailable';end if;end $$;
reset role;
select 'QA_COMMERCIAL_AUTHORSHIP: selling staff own-only CRM/author access and admin-only inbox passed';
