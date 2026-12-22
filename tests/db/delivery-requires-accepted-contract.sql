-- requires: store-delivery-isolation.sql
-- The delivery date is only recorded after the customer accepts the contract; scheduling stays allowed.
select set_config('qa.delivery.app_a3', gen_random_uuid()::text, true);
select set_config('qa.delivery.sale_a3', gen_random_uuid()::text, true);

insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.delivery.app_a3')::uuid,gen_random_uuid(),current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.customer_a')::uuid,10000,0,1,10000,current_date,current_setting('qa.delivery.user_a')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.delivery.sale_a3')::uuid,current_setting('qa.delivery.store_a')::uuid,current_setting('qa.delivery.app_a3')::uuid,10000,0,1,10000,10000,current_setting('qa.delivery.user_a')::uuid);

select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.delivery.user_a'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.delivery.store_a'))::text,true);
set local role authenticated;
-- Scheduling before the acceptance is fine.
insert into public.sale_deliveries(sale_id,store_id,scheduled_on,updated_by)
values(current_setting('qa.delivery.sale_a3')::uuid,current_setting('qa.delivery.store_a')::uuid,current_date+1,current_setting('qa.delivery.user_a')::uuid);
do $$declare denied boolean:=false; begin
  begin
    update public.sale_deliveries set delivered_on=current_date where sale_id=current_setting('qa.delivery.sale_a3')::uuid;
  exception when sqlstate 'P0D01' then denied:=true;
  end;
  if not denied then raise exception 'delivery was recorded before the contract acceptance'; end if;
end$$;
reset role;

-- After the acceptance the same store records the delivery.
update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Entrega QA',accepted_sha256=body_sha256,
  accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
where sale_id=current_setting('qa.delivery.sale_a3')::uuid and status='pending';
set local role authenticated;
update public.sale_deliveries set delivered_on=current_date where sale_id=current_setting('qa.delivery.sale_a3')::uuid;
reset role;
do $$begin
  if not exists(select 1 from public.sale_deliveries where sale_id=current_setting('qa.delivery.sale_a3')::uuid and delivered_on=current_date) then
    raise exception 'delivery after acceptance was not recorded';
  end if;
end$$;
