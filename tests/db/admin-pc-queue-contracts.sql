-- requires: store-agenda.sql
-- requires: operator-task-queue.sql
-- Applications and pending contracts share one stable, paginated projection.
insert into public.applications(store_id,customer_id,request_key,status,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at,sale_description)
select current_setting('qa.ag.store')::uuid,current_setting('qa.ag.customer')::uuid,gen_random_uuid(),'submitted',20000+n,1,20000+n,current_date+30,current_setting('qa.tq.a')::uuid,now(),'A12 application '||n
from generate_series(1,3)n;
insert into public.applications(store_id,customer_id,request_key,status,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at,sale_description)
select current_setting('qa.ag.store')::uuid,current_setting('qa.ag.customer')::uuid,gen_random_uuid(),'sale_completed',30000+n,1,30000+n,current_date+30,current_setting('qa.tq.a')::uuid,now(),'A12 contract '||n
from generate_series(1,3)n;
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
select gen_random_uuid(),current_setting('qa.ag.store')::uuid,a.id,a.proposed_sale_amount_cents,0,1,a.proposed_installment_cents,a.proposed_installment_cents,current_setting('qa.tq.a')::uuid
from public.applications a where a.sale_description like 'A12 contract %';
set constraints sales_create_contract,sales_zz_require_contract immediate;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.operator_analysis_queue(1,'todas','');
 if (p->>'count')::int<>6 or jsonb_array_length(p->'items')<>6 then raise exception 'A12 union count/pagination failed: %',p;end if;
 if (select count(*) from jsonb_array_elements(p->'items') item where item->>'item_type'='application')<>3 then raise exception 'A12 applications missing: %',p;end if;
 if (select count(*) from jsonb_array_elements(p->'items') item where item->>'item_type'='contract')<>3 then raise exception 'A12 contracts missing: %',p;end if;
 if exists(select 1 from jsonb_array_elements(p->'items') item where item->>'item_type'='contract' and item->>'contract_stage' is null) then raise exception 'A12 contract stage missing: %',p;end if;
 if (public.operator_analysis_queue(1,'todas','A12 sem resultado')->>'count')::int<>0 then raise exception 'A12 empty search failed';end if;
end$$;
reset role;
select 'QA_ADMIN_PC_QUEUE_CONTRACTS_PASS';
