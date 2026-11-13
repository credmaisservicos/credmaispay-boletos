-- requires: store-agenda.sql
-- Same enclosing rollback transaction and synthetic store as store-agenda.sql.
insert into public.store_quotations(store_id,customer_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,next_contact_on,created_by)
select current_setting('qa.ag.store')::uuid,current_setting('qa.ag.customer')::uuid,gen_random_uuid(),'CSV capacity '||n,10000,0,1,'monthly',current_date+30,current_date+1,current_setting('qa.ag.admin')::uuid from generate_series(1,5000)n;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;t timestamptz:=clock_timestamp();begin
 p:=public.module_export('loja_orcamentos','{"query":"CSV capacity"}');
 if (p->>'count')::int<>5000 or jsonb_array_length(p->'rows')<>5000 then raise exception 'full 5000-row CSV capacity failed';end if;
 raise notice 'CSV_CAPACITY_ELAPSED=%',clock_timestamp()-t;
end$$;
reset role;
insert into public.store_quotations(store_id,customer_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,created_by)
values(current_setting('qa.ag.store')::uuid,current_setting('qa.ag.customer')::uuid,gen_random_uuid(),'CSV capacity over limit',10000,0,1,'monthly',current_date+30,current_setting('qa.ag.admin')::uuid);
set local role authenticated;
do $$begin
 begin perform public.module_export('loja_orcamentos','{"query":"CSV capacity"}');raise exception '5001 quotes returned partial CSV';exception when program_limit_exceeded then null;end;
 if has_function_privilege('authenticated','private.store_quotations_data(integer,text,text,date,date,integer)','execute') or has_function_privilege('anon','private.store_agenda_data(integer,text,text,text,integer)','execute') then raise exception 'private query helper exposed';end if;
end$$;
reset role;
select 'QA_MODULE_EXPORTS_CAPACITY_PASS';
