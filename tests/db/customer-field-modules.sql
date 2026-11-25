-- Run inside a transaction after migration 131; all synthetic fixtures must be rolled back.
select set_config('qa.cf.coord',gen_random_uuid()::text,true);
select set_config('qa.cf.other',gen_random_uuid()::text,true);
select set_config('qa.cf.seller',gen_random_uuid()::text,true);
select set_config('qa.cf.store',gen_random_uuid()::text,true);
select set_config('qa.cf.customer',gen_random_uuid()::text,true);
select set_config('qa.cf.app',gen_random_uuid()::text,true);
select set_config('qa.cf.sale',gen_random_uuid()::text,true);
select set_config('qa.cf.token',replace(gen_random_uuid()::text,'-','')||'qa123456789',true);
insert into auth.users(id,email) values(current_setting('qa.cf.coord')::uuid,current_setting('qa.cf.coord')||'@example.invalid'),(current_setting('qa.cf.other')::uuid,current_setting('qa.cf.other')||'@example.invalid'),(current_setting('qa.cf.seller')::uuid,current_setting('qa.cf.seller')||'@example.invalid');
insert into public.user_memberships(user_id,role) values(current_setting('qa.cf.coord')::uuid,'field_agent'),(current_setting('qa.cf.other')::uuid,'field_agent'),(current_setting('qa.cf.seller')::uuid,'field_agent');
insert into public.field_agents(user_id,kind,full_name) values(current_setting('qa.cf.coord')::uuid,'coordinator','Coordinator Modules QA'),(current_setting('qa.cf.other')::uuid,'coordinator','Other Modules QA');
insert into public.field_agents(user_id,kind,coordinator_id,full_name) values(current_setting('qa.cf.seller')::uuid,'seller',current_setting('qa.cf.coord')::uuid,'Seller Modules QA');
insert into public.stores(id,name,slug) values(current_setting('qa.cf.store')::uuid,'Customer Field Modules QA','qa-cf-'||current_setting('qa.cf.store'));
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values(current_setting('qa.cf.customer')::uuid,current_setting('qa.cf.store')::uuid,'Customer Modules QA','52998224725','11999999999','qa@example.invalid',current_setting('qa.cf.coord')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
 values(current_setting('qa.cf.app')::uuid,gen_random_uuid(),current_setting('qa.cf.store')::uuid,current_setting('qa.cf.customer')::uuid,10000,1,10000,current_date+30,current_setting('qa.cf.coord')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
 values(current_setting('qa.cf.sale')::uuid,current_setting('qa.cf.store')::uuid,current_setting('qa.cf.app')::uuid,10000,0,1,10000,10000,current_setting('qa.cf.coord')::uuid);
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents) values(current_setting('qa.cf.store')::uuid,current_setting('qa.cf.sale')::uuid,1,current_date+30,10000);
insert into public.customer_sessions(cpf,token_hash) values('52998224725',encode(extensions.digest(current_setting('qa.cf.token'),'sha256'),'hex'));
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cf.seller'),'aal','aal2')::text,true);
set local role authenticated;
select set_config('qa.cf.opp',public.field_save_opportunity(null,current_setting('qa.cf.seller')::uuid,'Opportunity Modules QA','11999999999','qa-cf-'||current_setting('qa.cf.store'),'Geladeira','new',current_date,'Contato autorizado')::text,true);
select public.field_log_contact(current_setting('qa.cf.opp')::uuid,'visit','Visita realizada QA',current_date+1);
do $$declare ficha jsonb;again jsonb;begin
 ficha:=public.field_opportunity_submit(current_setting('qa.cf.opp')::uuid,'52998224725',true,repeat('a',64));
 if ficha->>'id' is null then raise exception 'native ficha was not created: %',ficha;end if;
 again:=public.field_opportunity_submit(current_setting('qa.cf.opp')::uuid,'52998224725',true,repeat('b',64));
 if again->>'error'<>'already_sent' then raise exception 'duplicate native ficha accepted';end if;
end$$;
do $$declare denied boolean:=false;begin
 if (select count(*) from public.field_opportunities where id=current_setting('qa.cf.opp')::uuid)<>1 then raise exception 'owner cannot read opportunity';end if;
 begin perform public.field_save_goal(current_setting('qa.cf.seller')::uuid,date_trunc('month',current_date)::date,1,1,1);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'seller set own goal';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cf.other'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 if exists(select 1 from public.field_opportunities where id=current_setting('qa.cf.opp')::uuid) then raise exception 'other team reads opportunity';end if;
 begin perform public.field_log_contact(current_setting('qa.cf.opp')::uuid,'call','Forbidden QA',null);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'other team mutated opportunity';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cf.coord'),'aal','aal2')::text,true);
set local role authenticated;
select public.field_save_goal(current_setting('qa.cf.seller')::uuid,date_trunc('month',current_date)::date,2,3,1);
do $$declare panel jsonb;begin
 panel:=public.field_modules_panel(date_trunc('month',current_date)::date);
 if not exists(select 1 from jsonb_array_elements(panel->'goals') g where g->>'seller_id'=current_setting('qa.cf.seller') and (g->>'actual_visits')::int=1 and (g->>'actual_conversions')::int=0) then raise exception 'real progress mismatch';end if;
end$$;
reset role;
-- Transfer BEFORE the store creates any proposal; ficha origin must remain the original team.
update public.field_agents set coordinator_id=current_setting('qa.cf.other')::uuid where user_id=current_setting('qa.cf.seller')::uuid;
-- A real native application matches the exact linked ficha; the persisted link drives conversion.
select set_config('qa.cf.linked_app',gen_random_uuid()::text,true);
select set_config('qa.cf.linked_sale',gen_random_uuid()::text,true);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
 values(current_setting('qa.cf.linked_app')::uuid,gen_random_uuid(),current_setting('qa.cf.store')::uuid,current_setting('qa.cf.customer')::uuid,10000,1,10000,current_date+30,current_setting('qa.cf.coord')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
 values(current_setting('qa.cf.linked_sale')::uuid,current_setting('qa.cf.store')::uuid,current_setting('qa.cf.linked_app')::uuid,10000,0,1,10000,10000,current_setting('qa.cf.coord')::uuid);
do $$declare panel jsonb;begin
 if (select application_id from public.field_opportunities where id=current_setting('qa.cf.opp')::uuid) is distinct from current_setting('qa.cf.linked_app')::uuid then raise exception 'native application not linked';end if;
 panel:=public.field_modules_panel(date_trunc('month',current_date)::date);
 if (select count(*) from public.field_opportunities o join public.sales s on s.application_id=o.application_id where o.id=current_setting('qa.cf.opp')::uuid and s.status<>'cancelled')<>1 then raise exception 'real sale not linked after transfer';end if;
end$$;
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status) values(current_setting('qa.cf.store')::uuid,current_setting('qa.cf.linked_sale')::uuid,1,current_date-10,10000,'overdue');
-- A second application from the same ficha must also retain the original team, beyond the first KPI link.
select set_config('qa.cf.second_app',gen_random_uuid()::text,true);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
 values(current_setting('qa.cf.second_app')::uuid,gen_random_uuid(),current_setting('qa.cf.store')::uuid,current_setting('qa.cf.customer')::uuid,10000,1,10000,current_date+30,current_setting('qa.cf.coord')::uuid,now());
do $$begin
 if (select count(*) from public.field_opportunity_applications where opportunity_id=current_setting('qa.cf.opp')::uuid)<>2 then raise exception 'not every native application retained its ficha snapshot';end if;
end$$;
-- The transfer must deny both applications, plus their customer/late information.

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cf.seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 if private.field_native_module_access(null,current_setting('qa.cf.second_app')::uuid,current_setting('qa.cf.seller')::uuid) then raise exception 'second native application leaked';end if;
 if jsonb_array_length(public.field_panel()->'forms')<>0 or jsonb_array_length(public.field_panel()->'late')<>0 then raise exception 'legacy panel leaked transferred opportunity';end if;
 if exists(select 1 from public.field_opportunities where id=current_setting('qa.cf.opp')::uuid) or exists(select 1 from public.field_monthly_goals where team_id=current_setting('qa.cf.coord')::uuid) then raise exception 'transfer leaked original carteira or goals';end if;
 begin perform public.field_log_contact(current_setting('qa.cf.opp')::uuid,'call','Forbidden after transfer QA',null);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'transferred seller mutated old opportunity';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cf.coord'),'aal','aal2')::text,true);
set local role authenticated;
select public.field_save_opportunity(current_setting('qa.cf.opp')::uuid,current_setting('qa.cf.coord')::uuid,'Opportunity Modules QA','11999999999','qa-cf-'||current_setting('qa.cf.store'),'Geladeira','closed',null,'Carteira reassumida');
reset role;
-- The old coordinator retains operational access; the new coordinator cannot inherit that history.
set local role authenticated;
do $$begin
 if not private.field_native_module_access(null,current_setting('qa.cf.second_app')::uuid,current_setting('qa.cf.seller')::uuid) then raise exception 'old coordinator lost second application access';end if;
 if not exists(select 1 from jsonb_array_elements(public.field_modules_panel(date_trunc('month',current_date)::date)->'goals') g where g->>'seller_id'=current_setting('qa.cf.coord') and (g->>'actual_conversions')::int=1) then raise exception 'real sale conversion not counted after reassignment';end if;
 if jsonb_array_length(public.field_panel()->'forms')<>1 or jsonb_array_length(public.field_panel()->'late')<>1 then raise exception 'old coordinator lost operational carteira';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cf.other'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
 if private.field_native_module_access(null,current_setting('qa.cf.second_app')::uuid,current_setting('qa.cf.seller')::uuid) then raise exception 'second native application leaked';end if;
 if jsonb_array_length(public.field_panel()->'forms')<>0 or jsonb_array_length(public.field_panel()->'late')<>0 then raise exception 'new coordinator inherited native opportunity history';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cf.coord'),'aal','aal2')::text,true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select public.reserve_sale_cancellation(current_setting('qa.cf.linked_sale')::uuid);
update public.sales set status='cancelled' where id=current_setting('qa.cf.linked_sale')::uuid;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cf.coord'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare panel jsonb;begin
 panel:=public.field_modules_panel(date_trunc('month',current_date)::date);
 if exists(select 1 from jsonb_array_elements(panel->'goals') g where (g->>'actual_conversions')::int>0) then raise exception 'cancelled sale counted';end if;
end$$;

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare q jsonb;r jsonb;again jsonb;begin
 q:=public.customer_renegotiation(current_setting('qa.cf.token'),current_setting('qa.cf.sale')::uuid,1000,3,0,false,null);
 if (q->>'total_cents')::bigint<>10000 or q->'installments'<>'[3000,3000,3000]'::jsonb then raise exception 'incorrect exact debt distribution: %',q;end if;
 if public.customer_renegotiation(repeat('z',43),current_setting('qa.cf.sale')::uuid,0,1,0,false,null)->>'error'<>'invalid_session' then raise exception 'invalid token accepted';end if;
 if public.customer_renegotiation(current_setting('qa.cf.token'),gen_random_uuid(),0,1,0,false,null)->>'error'<>'invalid' then raise exception 'foreign sale accepted';end if;
 if public.customer_renegotiation(current_setting('qa.cf.token'),current_setting('qa.cf.sale')::uuid,10001,1,0,false,null)->>'error'<>'invalid' then raise exception 'excess entry accepted';end if;
 if public.customer_renegotiation(current_setting('qa.cf.token'),current_setting('qa.cf.sale')::uuid,0,1,0,true,9999)->>'error'<>'changed' then raise exception 'stale debt accepted';end if;
 r:=public.customer_renegotiation(current_setting('qa.cf.token'),current_setting('qa.cf.sale')::uuid,1000,3,0,true,10000);
 again:=public.customer_renegotiation(current_setting('qa.cf.token'),current_setting('qa.cf.sale')::uuid,1000,3,0,true,10000);
 if r->>'request_id' is null or again->>'request_id' is distinct from r->>'request_id' or again->>'duplicate'<>'true' then raise exception 'request not idempotent: %, %',r,again;end if;
end$$;
reset role;
do $$begin
 if (select count(*) from public.customer_renegotiation_requests where sale_id=current_setting('qa.cf.sale')::uuid)<>1 then raise exception 'structured request missing or duplicated';end if;
 if (select count(*) from public.installments where sale_id=current_setting('qa.cf.sale')::uuid and status='scheduled')<>1 then raise exception 'proposal changed debt';end if;
end$$;
select 'QA_CUSTOMER_FIELD: exact debt, human request, duplicate, invalid token, foreign sale, owner/team RLS, denied writes, goals, visits and team transfer passed';
