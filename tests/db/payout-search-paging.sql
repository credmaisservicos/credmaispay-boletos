-- Synthetic ledger only. Run after migration149 inside the integrator's BEGIN/ROLLBACK.
create temp table qa_payout_users(kind text primary key,id uuid default gen_random_uuid());
insert into qa_payout_users(kind) values('admin_a'),('admin_b'),('cashier'),('manager'),('seller'),('operator');
insert into auth.users(id,email) select id,'qa-payout-'||id||'@example.invalid' from qa_payout_users;
select set_config('qa.payout.store_a',gen_random_uuid()::text,true),set_config('qa.payout.store_b',gen_random_uuid()::text,true);
select set_config('qa.payout.customer_a',gen_random_uuid()::text,true),set_config('qa.payout.customer_b',gen_random_uuid()::text,true);
insert into public.stores(id,name,slug,billing_start_on) select current_setting('qa.payout.store_'||suffix)::uuid,'Payout paging QA '||suffix,'qa-payout-'||current_setting('qa.payout.store_'||suffix),current_date from unnest(array['a','b'])suffix;
insert into public.user_memberships(user_id,store_id,role,staff_profile,operator_role)
select id,case when kind='operator' then null when kind='admin_b' then current_setting('qa.payout.store_b')::uuid else current_setting('qa.payout.store_a')::uuid end,
 case when kind='operator' then 'operator' when kind like 'admin_%' then 'store_admin' else 'store_staff' end,
 case kind when 'cashier' then 'caixa' when 'manager' then 'gerente' when 'seller' then 'vendedor' end,
 case when kind='operator' then 'analyst' end from qa_payout_users;
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
select current_setting('qa.payout.customer_'||suffix)::uuid,current_setting('qa.payout.store_'||suffix)::uuid,'Payout Search Broad QA',
 case when suffix='a' then '68000000001' else '68000000002' end,'11900000001','qa-payout-'||current_setting('qa.payout.customer_'||suffix)||'@example.invalid',
 (select id from qa_payout_users where kind='admin_'||suffix) from unnest(array['a','b'])suffix;
create temp table qa_payout_keys(n integer primary key,app_id uuid default gen_random_uuid(),sale_id uuid default gen_random_uuid(),payout_id uuid default gen_random_uuid());
insert into qa_payout_keys(n) select n from generate_series(1,1206)n;
insert into public.applications(id,store_id,customer_id,request_key,protocol,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,sale_description,created_by)
select k.app_id,current_setting(case when n=1206 then 'qa.payout.store_b' else 'qa.payout.store_a' end)::uuid,
 current_setting(case when n=1206 then 'qa.payout.customer_b' else 'qa.payout.customer_a' end)::uuid,gen_random_uuid(),'PAYQA-'||k.app_id,10000,1000,1,9000,current_date+30,'Payout search QA purchase',
 (select id from qa_payout_users where kind=case when n=1206 then 'admin_b' else 'admin_a' end) from qa_payout_keys k;
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by,payout_model)
select k.sale_id,a.store_id,k.app_id,10000,1000,1,9000,9000,a.created_by,'installments' from qa_payout_keys k join public.applications a on a.id=k.app_id;
insert into public.store_payouts(id,store_id,sale_id,source,amount_cents,gross_cents,commission_cents,status,created_at,completed_at)
select k.payout_id,s.store_id,s.id,'entry',950,1000,50,case when k.n<=1000 then 'pending' else 'completed' end,
 case k.n when 1 then '2026-11-09T02:59:59Z'::timestamptz when 2 then '2026-11-09T03:00:00Z'::timestamptz else '2026-11-10T12:00:00Z'::timestamptz end,
 case when k.n>1000 then '2026-11-10T13:00:00Z'::timestamptz end from qa_payout_keys k join public.sales s on s.id=k.sale_id;
grant select on qa_payout_users,qa_payout_keys to authenticated;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_payout_users where kind='admin_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare a jsonb;b jsonb;e jsonb;begin
 a:=public.store_payout_page(21,'Payout Search Broad QA');b:=public.store_payout_page(22,'Payout Search Broad QA');
 if (a->>'count')::int<>1205 or jsonb_array_length(a->'rows')<>50 or (a->>'amount_cents')::bigint<>1144750 then raise exception 'broad payout search/count/total truncated';end if;
 if exists(select 1 from jsonb_array_elements(a->'rows')x join jsonb_array_elements(b->'rows')y on x->>'id'=y->>'id') then raise exception 'unstable payout page boundary';end if;
 if a<>public.store_payout_page(21,'Payout Search Broad QA') then raise exception 'payout page order changed without data change';end if;
 if (a->'by_customer'->0->>'payout_count')::int<>1205 or (a->'by_customer'->0->>'amount_cents')::bigint<>1144750 then raise exception 'customer totals differ from filter';end if;
 a:=public.store_payout_page(999,'Payout Search Broad QA');if a->>'page'<>'25' or jsonb_array_length(a->'rows')<>5 then raise exception 'last real payout page not restored';end if;
 e:=public.store_payout_page(1,'Payout Search Broad QA',null,null,null,null,true);
 if (e->>'count')::int<>1205 or jsonb_array_length(e->'rows')<>1205 then raise exception 'payout CSV exceeds API row limit but is incomplete';end if;
 if exists(select 1 from jsonb_array_elements(e->'rows')r where (r->>'store_id')::uuid<>current_setting('qa.payout.store_a')::uuid or r?'provider_transfer_id' or r?'last_error_code') then raise exception 'store export leaked scope/operator internals';end if;
 -- Native helper strips display punctuation before this RPC. Direct digit search has identical scope.
 a:=public.store_payout_page(1,'68000000001');if a->>'count'<>'1205' then raise exception 'CPF payout search failed';end if;
 a:=public.store_payout_page(1,'PAYQA-'||(select app_id from qa_payout_keys where n=1205));if a->>'count'<>'1' then raise exception 'protocol payout search failed';end if;
 a:=public.store_payout_page(1,'Payout Search Broad QA',array['completed'],'entry','2026-11-10','2026-11-10');
 e:=public.store_payout_page(1,'Payout Search Broad QA',array['completed'],'entry','2026-11-10','2026-11-10',true);
 if a->>'count'<>'205' or e->>'count'<>a->>'count' or (e->>'amount_cents')::bigint<>194750 then raise exception 'status/source/date list-export filters differ';end if;
 a:=public.store_payout_page(1,'',null,null,'2026-11-09','2026-11-09');if a->>'count'<>'1' then raise exception 'payout dates are not Brazil calendar dates';end if;
 begin perform public.operator_payout_page();raise exception 'store user read operator payouts';exception when insufficient_privilege then null;end;
 begin perform private.payout_search_data(false,1,'',null,null,current_setting('qa.payout.store_b')::uuid,null,null,false);raise exception 'foreign helper store accepted';exception when insufficient_privilege then null;end;
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_payout_users where kind='admin_b'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.store_payout_page(1,'Payout Search Broad QA');
 if p->>'count'<>'1' or p->'rows'->0->>'store_id'<>current_setting('qa.payout.store_b') then raise exception 'other store scope leaked payouts';end if;
end$$;
reset role;

-- Financial store profiles remain authorized; sellers cannot read this ledger.
do $$declare who text;p jsonb;begin
 foreach who in array array['cashier','manager'] loop
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_payout_users where kind=who),'aal','aal2')::text,true);
  set local role authenticated;
  p:=public.store_payout_page();if p->>'count'<>'1205' then raise exception 'financial profile lost payouts: %',who;end if;
  reset role;
 end loop;
end$$;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_payout_users where kind='seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin begin perform public.store_payout_page();raise exception 'seller read financial payouts';exception when insufficient_privilege then null;end;end$$;
reset role;

-- An analyst retains read access across stores; payout writes are unchanged by this migration.
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_payout_users where kind='operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare a jsonb;begin
 a:=public.operator_payout_page(1,'Payout Search Broad QA');if a->>'count'<>'1206' then raise exception 'operator cross-store search truncated';end if;
 a:=public.operator_payout_page(13,'Payout Search Broad QA',null,current_setting('qa.payout.store_a')::uuid);
 if a->>'count'<>'1205' or jsonb_array_length(a->'rows')<>5 then raise exception 'operator store filter pagination mismatch';end if;
 a:=public.operator_payout_page(1,'Payout Search Broad QA',array['pending'],current_setting('qa.payout.store_a')::uuid);
 if a->'rows'->0->>'id'<>(select payout_id::text from qa_payout_keys where n=1) then raise exception 'pending payouts no longer oldest first';end if;
 if a->>'count'<>'1000' then raise exception 'operator pending status lost';end if;
end$$;
reset role;
update public.user_memberships set operator_role='finance' where user_id=(select id from qa_payout_users where kind='operator');
set local role authenticated;
do $$declare e jsonb;begin
 e:=public.operator_payout_page(1,'Payout Search Broad QA',null,current_setting('qa.payout.store_a')::uuid,null,null,true);
 if jsonb_array_length(e->'rows')<>1205 then raise exception 'operator finance export pagination mismatch';end if;
end$$;
reset role;
do $$begin
 if has_function_privilege('anon','public.store_payout_page(integer,text,text[],text,date,date,boolean)','execute') or has_function_privilege('anon','public.operator_payout_page(integer,text,text[],uuid,date,date,boolean)','execute') then raise exception 'anonymous payout RPC exposed';end if;
 if exists(select 1 from pg_proc where oid in('public.store_payout_page(integer,text,text[],text,date,date,boolean)'::regprocedure,'public.operator_payout_page(integer,text,text[],uuid,date,date,boolean)'::regprocedure,'private.payout_search_data(boolean,integer,text,text[],text,uuid,date,date,boolean)'::regprocedure) and prosecdef) then raise exception 'payout search bypasses native RLS';end if;
end$$;
select 'QA_PAYOUT_SEARCH_PAGING_PASS';
