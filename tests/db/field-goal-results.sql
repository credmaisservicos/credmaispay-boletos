-- Run in the integrator's enclosing transaction and ROLLBACK synthetic fixtures.
create temporary table qa_fg_ids (key text primary key,id uuid default gen_random_uuid()) on commit drop;
grant select on qa_fg_ids to authenticated;
insert into qa_fg_ids(key) values ('coord'),('other'),('seller'),('store_user'),('store'),('customer'),('opp'),('opp_other'),('app1'),('app2'),('draft'),('before'),('after');
insert into auth.users(id,email) select id,id||'@example.invalid' from qa_fg_ids where key in('coord','other','seller','store_user');
insert into public.stores(id,name,slug) select id,'Field results QA','qa-fg-'||id from qa_fg_ids where key='store';
insert into public.user_memberships(user_id,role) select id,'field_agent' from qa_fg_ids where key in('coord','other','seller');
insert into public.user_memberships(user_id,role,store_id) select u.id,'store_admin',s.id from qa_fg_ids u cross join qa_fg_ids s where u.key='store_user' and s.key='store';
insert into public.field_agents(user_id,kind,full_name) select id,'coordinator','QA '||key from qa_fg_ids where key in('coord','other');
insert into public.field_agents(user_id,kind,coordinator_id,full_name) select id,'seller',(select id from qa_fg_ids where key='coord'),'QA Seller' from qa_fg_ids where key='seller';
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) select c.id,s.id,'Field results QA','19000000091','11999999999','fg@example.invalid',u.id from qa_fg_ids c cross join qa_fg_ids s cross join qa_fg_ids u where c.key='customer' and s.key='store' and u.key='store_user';
insert into public.field_opportunities(id,team_id,owner_id,full_name,phone,store_slug,interest,stage,created_at)
select o.id,c.id,v.id,'Field results QA','11999999999','qa-fg-'||s.id,'Produto','closed','2026-06-01 03:00Z' from qa_fg_ids o cross join qa_fg_ids c cross join qa_fg_ids v cross join qa_fg_ids s where o.key in('opp','opp_other') and c.key=case when o.key='opp' then 'coord' else 'other' end and v.key=case when o.key='opp' then 'seller' else 'other' end and s.key='store';
insert into public.field_monthly_goals(team_id,seller_id,month,visits,opportunities,conversions) select c.id,s.id,'2026-06-01',0,1,1 from qa_fg_ids c cross join qa_fg_ids s where c.key='coord' and s.key='seller';
insert into public.field_contact_events(opportunity_id,actor_id,kind,result,created_at)
select o.id,s.id,'visit','Visita QA',d from qa_fg_ids o cross join qa_fg_ids s cross join unnest(array['2026-06-01 02:59:59Z'::timestamptz,'2026-06-01 03:00Z'::timestamptz,'2026-07-01 02:59:59Z'::timestamptz,'2026-07-01 03:00Z'::timestamptz]) d where o.key='opp' and s.key='seller';
insert into public.applications(id,request_key,store_id,customer_id,status,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at,created_at)
select a.id,gen_random_uuid(),s.id,c.id,case when a.key='draft' then 'draft' else 'submitted' end,10000,1,10000,'2026-08-01',u.id,now(),case a.key when 'before' then '2026-06-01 02:59:59Z'::timestamptz when 'after' then '2026-07-01 03:00Z'::timestamptz else '2026-06-01 03:00Z'::timestamptz end from qa_fg_ids a cross join qa_fg_ids s cross join qa_fg_ids c cross join qa_fg_ids u where a.key in('app1','app2','draft','before','after') and s.key='store' and c.key='customer' and u.key='store_user';
insert into public.field_opportunity_applications(application_id,opportunity_id) select a.id,o.id from qa_fg_ids a cross join qa_fg_ids o where a.key in('app1','app2','draft','before','after') and o.key='opp';
insert into public.sales(store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by,status,created_at)
select s.id,a.id,10000,0,1,12000,12000,u.id,case when a.key='app2' then 'cancelled' else 'active' end,case a.key when 'after' then '2026-07-01 03:00Z'::timestamptz when 'app1' then '2026-06-01 03:00Z'::timestamptz else '2026-07-01 02:59:59Z'::timestamptz end from qa_fg_ids a cross join qa_fg_ids s cross join qa_fg_ids u where a.key in('app1','app2','before','after') and s.key='store' and u.key='store_user';
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;g jsonb;begin
 p:=public.field_goal_results('2026-06-01');
 select x into g from jsonb_array_elements(p->'items') x where x->>'seller_id'=(select id::text from qa_fg_ids where key='seller');
 if (g->>'proposals')::int<>2 or (g->>'sales')::int<>2 or (g->>'sales_cents')::bigint<>20000 or (g->>'actual_conversions')::int<>1 or (g->>'actual_visits')::int<>2 or (g->>'actual_opportunities')::int<>1 or (g->>'visits')::int<>0 or (g->>'conversions')::int<>1 then raise exception 'counts/month/draft/cancellation/money mismatch: %',g;end if;
 if jsonb_array_length(p->'items')<>1 then raise exception 'seller saw another carteira';end if;
 begin perform public.field_goal_results('2026-06-02');raise exception 'invalid month accepted';exception when invalid_parameter_value then null;end;
end$$;
reset role;
-- Transfer preserves the original team snapshot: neither seller nor new team inherits it.
update public.field_agents set coordinator_id=(select id from qa_fg_ids where key='other') where user_id=(select id from qa_fg_ids where key='seller');
set local role authenticated;
do $$begin if exists(select 1 from jsonb_array_elements(public.field_goal_results('2026-06-01')->'items') g where (g->>'sales')::int<>0 or (g->>'proposals')::int<>0 or (g->>'conversions')::int<>0) then raise exception 'transferred seller inherited history';end if;end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='coord'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin if not exists(select 1 from jsonb_array_elements(public.field_goal_results('2026-06-01')->'items') g where g->>'seller_id'=(select id::text from qa_fg_ids where key='seller') and (g->>'sales')::int=2 and (g->>'proposals')::int=2 and (g->>'conversions')::int=1) then raise exception 'original coordinator lost snapshot results/goals';end if;end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='other'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin if exists(select 1 from jsonb_array_elements(public.field_goal_results('2026-06-01')->'items') g where (g->>'sales')::int<>0 or (g->>'proposals')::int<>0) then raise exception 'new coordinator inherited history';end if;end$$;
reset role;
update public.field_agents set active=false where user_id=(select id from qa_fg_ids where key='seller');
do $$declare u uuid;denied boolean;begin
 for u in select id from qa_fg_ids where key in('seller','store_user') loop
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',u,'aal','aal2')::text,true);
 denied:=false;begin perform public.field_goal_results('2026-06-01');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'inactive/store identity accepted';end if;
 end loop;
end$$;
select 'QA_FIELD_GOAL_RESULTS: distinct native proposals/sales, Brasilia month, goals and snapshot isolation passed';
