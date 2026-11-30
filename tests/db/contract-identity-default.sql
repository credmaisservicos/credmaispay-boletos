-- requires: store-delivery-isolation.sql

-- With the platform switch on, a new sale's contract requires identity; contracts issued before keep theirs.
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_customer uuid:=current_setting('qa.delivery.customer_a')::uuid;
  v_user uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_app uuid:=gen_random_uuid();
  v_sale uuid:=gen_random_uuid();
begin
  update public.platform_settings set contract_identity_required=true where singleton;
  if (select identity_required from public.sale_contracts where sale_id=current_setting('qa.delivery.sale_a')::uuid) then
    raise exception 'switch changed a contract that already existed';
  end if;
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_app,gen_random_uuid(),v_store,v_customer,10000,0,1,10000,current_date,v_user,now());
  insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
  values(v_sale,v_store,v_app,10000,0,1,10000,10000,v_user);
  set constraints all immediate;
  if (select identity_required from public.sale_contracts where sale_id=v_sale) is not true then
    raise exception 'new contract did not require identity with the switch on';
  end if;
end $$;
