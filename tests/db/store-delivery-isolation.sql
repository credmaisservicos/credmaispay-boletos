-- Run after all migrations in the isolated Supabase test database; the runner wraps this file in a transaction.
-- This shared fixture records deliveries on sales whose contracts stay pending for the tests that reuse it;
-- the acceptance rule is covered by delivery-requires-accepted-contract.sql and is switched back on at the end.
alter table public.sale_deliveries disable trigger sale_deliveries_contract_accepted;
do $$declare k text; begin
  for k in select unnest(array['store_a','store_b','user_a','user_b','customer_a','customer_b','app_a','app_b','sale_a','sale_b']) loop
    perform set_config('qa.delivery.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;

insert into auth.users(id,email) values
  (current_setting('qa.delivery.user_a')::uuid,current_setting('qa.delivery.user_a')||'@example.invalid'),
  (current_setting('qa.delivery.user_b')::uuid,current_setting('qa.delivery.user_b')||'@example.invalid');
insert into public.stores(id,name,slug) values
  (current_setting('qa.delivery.store_a')::uuid,'Delivery A','delivery-a-'||current_setting('qa.delivery.store_a')),
  (current_setting('qa.delivery.store_b')::uuid,'Delivery B','delivery-b-'||current_setting('qa.delivery.store_b'));
insert into public.user_memberships(user_id,store_id,role) values
  (current_setting('qa.delivery.user_a')::uuid,current_setting('qa.delivery.store_a')::uuid,'store_admin'),
  (current_setting('qa.delivery.user_b')::uuid,current_setting('qa.delivery.store_b')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
  (current_setting('qa.delivery.customer_a')::uuid,current_setting('qa.delivery.store_a')::uuid,'Delivery A','19100000146','','',current_setting('qa.delivery.user_a')::uuid),
  (current_setting('qa.delivery.customer_b')::uuid,current_setting('qa.delivery.store_b')::uuid,'Delivery B','19100000272','','',current_setting('qa.delivery.user_b')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values
  (current_setting('qa.delivery.app_a')::uuid,gen_random_uuid(),current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.customer_a')::uuid,10000,0,1,10000,current_date,current_setting('qa.delivery.user_a')::uuid,now()),
  (current_setting('qa.delivery.app_b')::uuid,gen_random_uuid(),current_setting('qa.delivery.store_b')::uuid,current_setting('qa.delivery.customer_b')::uuid,10000,0,1,10000,current_date,current_setting('qa.delivery.user_b')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values
  (current_setting('qa.delivery.sale_a')::uuid,current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.app_a')::uuid,10000,0,1,10000,10000,current_setting('qa.delivery.user_a')::uuid),
  (current_setting('qa.delivery.sale_b')::uuid,current_setting('qa.delivery.store_b')::uuid,current_setting('qa.delivery.app_b')::uuid,10000,0,1,10000,10000,current_setting('qa.delivery.user_b')::uuid);
insert into public.sale_deliveries(sale_id,store_id,updated_by)
values(current_setting('qa.delivery.sale_a')::uuid,current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.user_a')::uuid);
set constraints all immediate;

select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.delivery.user_a'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.delivery.store_a'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  update public.sale_deliveries set delivered_on=current_date where sale_id=current_setting('qa.delivery.sale_a')::uuid;
  begin
    update public.sale_deliveries set sale_id=current_setting('qa.delivery.sale_b')::uuid,delivered_on=current_date
    where sale_id=current_setting('qa.delivery.sale_a')::uuid;
  exception when insufficient_privilege then denied:=true;
    when invalid_parameter_value then
      if sqlerrm <> 'delivery identity is immutable' then raise; end if;
      denied:=true;
  end;
  if not denied then raise exception 'store A reassigned its delivery record to store B sale'; end if;
  if not exists(select 1 from public.sale_deliveries where sale_id=current_setting('qa.delivery.sale_a')::uuid and delivered_on=current_date) then
    raise exception 'valid delivery update in the active store failed';
  end if;
end$$;
reset role;
do $$begin
  if private.sale_cancel_blocker(current_setting('qa.delivery.sale_b')::uuid) is not null then
    raise exception 'rejected cross-store delivery update blocked cancellation of store B sale';
  end if;
end$$;

alter table public.sale_deliveries enable trigger sale_deliveries_contract_accepted;
