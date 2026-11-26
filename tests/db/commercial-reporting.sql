-- Integrator runs in one enclosing transaction after backup, then ROLLBACK.
select set_config('qa.cr.store',gen_random_uuid()::text,true);
select set_config('qa.cr.other_store',gen_random_uuid()::text,true);
select set_config('qa.cr.user',gen_random_uuid()::text,true);
select set_config('qa.cr.other',gen_random_uuid()::text,true);
select set_config('qa.cr.cashier',gen_random_uuid()::text,true);
select set_config('qa.cr.operator',gen_random_uuid()::text,true);
select set_config('qa.cr.seller',gen_random_uuid()::text,true);
select set_config('qa.cr.analyst',gen_random_uuid()::text,true);
select set_config('qa.cr.customer',gen_random_uuid()::text,true);
select set_config('qa.cr.interest',gen_random_uuid()::text,true);
select set_config('qa.cr.app',gen_random_uuid()::text,true);
select set_config('qa.cr.sale',gen_random_uuid()::text,true);
insert into auth.users(id,email) select current_setting('qa.cr.'||key)::uuid,'qa-cr-'||current_setting('qa.cr.'||key)||'@example.invalid' from unnest(array['user','other','cashier','operator','seller','analyst'])key;
insert into public.stores(id,name,slug) select current_setting('qa.cr.'||key)::uuid,'Reporting QA '||key,'qa-cr-'||current_setting('qa.cr.'||key) from unnest(array['store','other_store'])key;
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
(current_setting('qa.cr.user')::uuid,current_setting('qa.cr.store')::uuid,'store_admin',null),
(current_setting('qa.cr.other')::uuid,current_setting('qa.cr.other_store')::uuid,'store_admin',null),
(current_setting('qa.cr.seller')::uuid,current_setting('qa.cr.store')::uuid,'store_staff','vendedor'),
(current_setting('qa.cr.cashier')::uuid,current_setting('qa.cr.store')::uuid,'store_staff','caixa');
insert into public.user_memberships(user_id,role,operator_role)values(current_setting('qa.cr.analyst')::uuid,'operator','analyst'),(current_setting('qa.cr.operator')::uuid,'operator','admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values(current_setting('qa.cr.customer')::uuid,current_setting('qa.cr.store')::uuid,'Reporting synthetic','19100000001','11900000001','reporting@example.invalid',current_setting('qa.cr.user')::uuid);
insert into public.customer_sessions(cpf,token_hash) values('19100000001',encode(extensions.digest(repeat('R',43),'sha256'),'hex')),('19100000002',encode(extensions.digest(repeat('S',43),'sha256'),'hex'));
insert into public.customer_purchase_interests(id,store_id,cpf,request_key,contact_name,contact_phone,description,amount_cents,entry_cents,installment_count,payment_frequency,created_at)
select case when n=1 then current_setting('qa.cr.interest')::uuid else gen_random_uuid()end,current_setting('qa.cr.store')::uuid,'19100000001',gen_random_uuid(),'Synthetic','11900000001','Reporting interest '||n,100001,1,3,'monthly','2026-01-01 12:00Z'::timestamptz+(n||' seconds')::interval from generate_series(1,205)n;
insert into public.applications(id,store_id,customer_id,request_key,status,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,sale_description,created_by,consent_at,created_at)
values(current_setting('qa.cr.app')::uuid,current_setting('qa.cr.store')::uuid,current_setting('qa.cr.customer')::uuid,gen_random_uuid(),'draft',100001,1,3,33334,'2026-02-01','Reporting synthetic sale',current_setting('qa.cr.user')::uuid,null,'2026-01-02 12:00Z');
insert into public.store_quotations(store_id,customer_id,interest_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,created_by,stage,application_id,created_at)
select current_setting('qa.cr.store')::uuid,current_setting('qa.cr.customer')::uuid,current_setting('qa.cr.interest')::uuid,gen_random_uuid(),'Reporting quotation '||n,100001,1,3,'monthly','2026-12-01',current_setting('qa.cr.user')::uuid,case when n=1 then 'converted' else 'closed' end,case when n=1 then current_setting('qa.cr.app')::uuid else null end,'2026-01-02 12:00Z'::timestamptz+(n||' seconds')::interval from generate_series(1,205)n;
insert into public.application_decisions(store_id,application_id,operator_id,action,approved_sale_amount_cents,approved_entry_cents,approved_installment_count,approved_installment_cents,approved_addon_rate_bps,approved_total_installments_cents,approved_payment_frequency,valid_until,created_at)
select current_setting('qa.cr.store')::uuid,current_setting('qa.cr.app')::uuid,current_setting('qa.cr.operator')::uuid,'approved',100001,1,3,33334,0,100000,'monthly','2026-12-01','2026-01-03 12:00Z'::timestamptz+(n||' seconds')::interval from generate_series(1,2)n;
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by,created_at)
values(current_setting('qa.cr.sale')::uuid,current_setting('qa.cr.store')::uuid,current_setting('qa.cr.app')::uuid,100001,1,3,33334,100000,current_setting('qa.cr.user')::uuid,'2026-01-04 12:00Z');
insert into public.store_aftersale_events(store_id,sale_id,request_key,kind,notes,created_by,created_at)
select current_setting('qa.cr.store')::uuid,current_setting('qa.cr.sale')::uuid,gen_random_uuid(),'resolved','Reporting history '||n,current_setting('qa.cr.user')::uuid,'2026-01-04 13:00Z'::timestamptz+(n||' seconds')::interval from generate_series(1,1025)n;
insert into public.operator_expenses(competence,category,description,amount_cents,status,created_by,updated_by,created_at)
select '2026-01-01','comercial','Reporting expense '||n,101,'paid',current_setting('qa.cr.operator')::uuid,current_setting('qa.cr.operator')::uuid,'2026-01-01 12:00Z'::timestamptz+(n||' seconds')::interval from generate_series(1,205)n;
insert into public.operator_prospects(name,contact,owner_id,stage,created_by,updated_by,created_at)
select 'Reporting prospect '||n,'Synthetic contact',current_setting('qa.cr.operator')::uuid,'closed',current_setting('qa.cr.operator')::uuid,current_setting('qa.cr.operator')::uuid,'2026-01-01 12:00Z'::timestamptz+(n||' seconds')::interval from generate_series(1,205)n;
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',current_setting('qa.cr.user'))::text,true);
set local role authenticated;
do $$declare r jsonb; f jsonb;begin
 r:=public.store_interests_page(11,'Reporting','', '2026-01-01','2026-01-31');
 if (r->>'total')::int<>205 or jsonb_array_length(r->'items')<>5 then raise exception 'interest pagination/count truncated above 200';end if;
 if (public.store_interests_page(1,'','',null,null,current_setting('qa.cr.interest')::uuid)->>'total')::int<>1 then raise exception 'old lead direct read failed';end if;
 r:=public.store_quotations_page(11,'Reporting','', '2026-01-01','2026-01-31');
 if (r->>'total')::int<>205 or jsonb_array_length(r->'items')<>5 then raise exception 'quotation page/count truncated';end if;
 if (public.store_quotations_page(1,'Reporting','converted',null,null)->>'total')::int<>1 then raise exception 'quotation stage filter failed';end if;
 f:=public.commercial_funnel('2026-01-01','2026-01-31');
 if (f->>'interests')::int<>205 or (f->>'quotes')::int<>205 or (f->>'proposals')::int<>1 or (f->>'approved')::int<>1 or (f->>'sales')::int<>1 or (f->>'sales_cents')::bigint<>100001 then raise exception 'funnel joins duplicated counts/money %',f;end if;
 if (f#>>'{cohort,quotes}')::int<>1 or (f#>>'{cohort,proposals}')::int<>1 or (f#>>'{cohort,sales}')::int<>1 then raise exception 'cohort counts quote rows instead of distinct interests';end if;
 f:=public.commercial_funnel('2026-01-04','2026-01-04');
 if (f->>'interests')::int<>0 or (f->>'sales')::int<>1 or (f#>>'{cohort,sales}')::int<>0 then raise exception 'period volume confused with cohort';end if;
 if (select count(*)from public.store_aftersale_events where sale_id=current_setting('qa.cr.sale')::uuid)<>1025 then raise exception 'aftersale history truncated';end if;
 if (select count(*)from(select id from public.store_aftersale_events where sale_id=current_setting('qa.cr.sale')::uuid order by created_at desc,id desc offset 1020 limit 20)p)<>5 then raise exception 'old history page missing';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',current_setting('qa.cr.other'))::text,true);
set local role authenticated;
do $$begin
 if (public.store_interests_page()->>'total')::int<>0 or (public.store_quotations_page()->>'total')::int<>0 then raise exception 'foreign store rows leaked';end if;
 if (public.commercial_funnel('2026-01-01','2026-01-31')->>'sales_cents')::bigint<>0 then raise exception 'foreign store money leaked';end if;
 if exists(select 1 from public.store_aftersale_events where sale_id=current_setting('qa.cr.sale')::uuid) then raise exception 'foreign history leaked';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cr.seller'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false;f jsonb;begin
 f:=public.commercial_funnel('2026-01-01','2026-01-31');
 if (f->>'sales_cents')::bigint<>0 or (f->>'quotes')::int<>0 or (f->>'interests')::int<>0 then raise exception 'seller saw other authors funnel under shared store visibility';end if;
 begin perform public.commercial_funnel('2026-01-01','2026-01-31',null,current_setting('qa.cr.user')::uuid);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'seller requested another author';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.cr.analyst'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 begin perform public.commercial_funnel('2026-01-01','2026-01-31');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'analyst read financial funnel';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.cr.cashier'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
 begin perform public.commercial_funnel('2026-01-01','2026-01-31');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'cashier accessed sales funnel';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.cr.operator'))::text,true);
set local role authenticated;
do $$begin
 if (public.commercial_funnel('2026-01-01','2026-01-31',current_setting('qa.cr.store')::uuid)->>'sales_cents')::bigint<>100001 then raise exception 'authorized operator sales aggregate incorrect';end if;
 if (select count(*)from public.operator_expenses where description like 'Reporting expense %')<>205 then raise exception 'expense total truncated';end if;
 if (select sum(amount_cents)from public.operator_expenses where description like 'Reporting expense %')<>20705 then raise exception 'expense money totals incorrect';end if;
 if (select count(*)from(select id from public.operator_prospects where name like 'Reporting prospect %' and stage='closed' order by created_at desc,id desc offset 200 limit 20)x)<>5 then raise exception 'old closed prospects inaccessible';end if;
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare r jsonb;begin
 r:=public.customer_interests_page(repeat('R',43),11,'Reporting','', '2026-01-01','2026-01-31');
 if (r->>'total')::int<>205 or jsonb_array_length(r->'items')<>5 then raise exception 'token customer page truncated';end if;
 if exists(select 1 from jsonb_array_elements(r->'items')i where i ? 'cpf' or i ? 'contact_phone') then raise exception 'private fields leaked to customer';end if;
 if (public.customer_interests_page(repeat('S',43))->>'total')::int<>0 then raise exception 'foreign customer rows leaked';end if;
 if public.customer_interests_page(repeat('X',43)) is not null then raise exception 'invalid token accessed reporting';end if;
end$$;
reset role;
select 'QA_COMMERCIAL_REPORTING: >200 entities, >1000 history, exact pages/count, first approval, coherent cohort, money without joins, JWT store/operator/cashier and customer tokens passed';
