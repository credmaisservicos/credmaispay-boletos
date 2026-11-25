-- requires: payment-method-exclusivity.sql
-- Run after all migrations in the isolated Supabase test database; the runner rolls everything back.
select set_config('qa.proof.app', gen_random_uuid()::text, true);
select set_config('qa.proof.sale', gen_random_uuid()::text, true);
select set_config('qa.proof.installment_cancelled', gen_random_uuid()::text, true);
select set_config('qa.proof.installment_open', gen_random_uuid()::text, true);
select set_config('qa.proof.authorization', gen_random_uuid()::text, true);
select set_config('qa.proof.portal_token', translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_'), true);

set constraints all deferred;
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,
  proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.proof.app')::uuid,gen_random_uuid(),current_setting('qa.payments.store')::uuid,
  current_setting('qa.payments.customer')::uuid,10000,1000,2,4500,current_date-30,current_setting('qa.payments.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,entry_status,entry_charge_method,entry_charge_id,
  entry_pix_copy_paste,entry_charge_expires_at,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.proof.sale')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.proof.app')::uuid,
  10000,1000,'pending','customer_pix','asaas:production:pay_entry_stale','entry-pix-stale',now()+interval '1 day',2,4500,9000,
  current_setting('qa.payments.owner')::uuid);
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents,provider_charge_id,pix_copy_paste,pix_expires_at)
values
  (current_setting('qa.proof.installment_cancelled')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.proof.sale')::uuid,
    1,current_date-30,4500,'asaas:production:pay_partial_done','pix-cancelled',now()+interval '1 day'),
  (current_setting('qa.proof.installment_open')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.proof.sale')::uuid,
    2,current_date-1,4500,'asaas:production:pay_partial_open','pix-still-open',now()+interval '1 day');
insert into public.sale_contracts(store_id,sale_id,template_version,body,body_sha256)
values(current_setting('qa.payments.store')::uuid,current_setting('qa.proof.sale')::uuid,1,'Partial cancellation QA contract',
  encode(extensions.digest('Partial cancellation QA contract','sha256'),'hex'))
on conflict(sale_id) do nothing;
update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Payment Guard QA',accepted_sha256=body_sha256,
  accepted_pdf_sha256=repeat('b',64),accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
where sale_id=current_setting('qa.proof.sale')::uuid and status='pending';
set constraints all immediate;
insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,
  external_reference,remote_id,state)
values
  (current_setting('qa.payments.store')::uuid,'production','charge','partial-done-key','installment:'||current_setting('qa.proof.installment_cancelled'),
    repeat('a',64),4500,'PIX','partial-done-'||current_setting('qa.proof.sale'),'pay_partial_done','created'),
  (current_setting('qa.payments.store')::uuid,'production','charge','partial-open-key','installment:'||current_setting('qa.proof.installment_open'),
    repeat('b',64),4500,'PIX','partial-open-'||current_setting('qa.proof.sale'),'pay_partial_open','created');
insert into public.pix_automatic_authorizations(id,sale_id,store_id,environment,remote_id,status,frequency,value_cents,customer_id)
values(current_setting('qa.proof.authorization')::uuid,current_setting('qa.proof.sale')::uuid,current_setting('qa.payments.store')::uuid,'production','aut_partial_done','active',
  'MONTHLY',4500,'qa-customer');
insert into public.customer_portal_links(store_id,sale_id,token_hash,created_by,expires_at)
values(current_setting('qa.payments.store')::uuid,current_setting('qa.proof.sale')::uuid,
  encode(extensions.digest(current_setting('qa.proof.portal_token'),'sha256'),'hex'),current_setting('qa.payments.owner')::uuid,now()+interval '1 day');

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.payments.owner'),'role','service_role')::text,true);
set local role service_role;
do $$declare r jsonb; v_claim uuid; begin
  r:=public.reserve_customer_payment_proof(current_setting('qa.payments.session'),current_setting('qa.proof.sale')::uuid);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'partial cancellation QA reservation was not created: %',r; end if;
  perform set_config('qa.proof.reservation',v_claim::text,true);
  perform public.reconcile_customer_payment_proof_cancellations(v_claim,
    array['asaas:production:pay_partial_done'],array[current_setting('qa.proof.authorization')::uuid]);
  if exists(select 1 from public.installments where id=current_setting('qa.proof.installment_cancelled')::uuid
      and (provider_charge_id is not null or pix_copy_paste is not null)) then
    raise exception 'confirmed cancelled installment charge remained locally active';
  end if;
  if not exists(select 1 from public.installments where id=current_setting('qa.proof.installment_open')::uuid
      and provider_charge_id='asaas:production:pay_partial_open' and pix_copy_paste='pix-still-open') then
    raise exception 'reconciliation changed the charge that was not confirmed cancelled';
  end if;
  if not exists(select 1 from public.asaas_operations where remote_id='pay_partial_done' and state='closed')
    or not exists(select 1 from public.asaas_operations where remote_id='pay_partial_open' and state='created') then
    raise exception 'reconciliation closed the wrong Asaas operation';
  end if;
  if not exists(select 1 from public.pix_automatic_authorizations where id=current_setting('qa.proof.authorization')::uuid and status='cancelled') then
    raise exception 'confirmed authorization cancellation was not reconciled';
  end if;
  if not exists(select 1 from public.sale_payment_creations where reservation_id=v_claim and expires_at>now()) then
    raise exception 'partial cancellation reconciliation unexpectedly released its proof claim';
  end if;
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','anon')::text,true);
set local role anon;
do $$declare v_portal jsonb; v_overview jsonb; v_purchase jsonb; v_count integer; begin
  v_portal:=public.portal_view(current_setting('qa.proof.portal_token'));
  if (v_portal->>'payment_review_pending')::boolean or not (v_portal->>'payment_update_pending')::boolean then
    raise exception 'portal did not report the retained charge update';
  end if;
  if v_portal->'entry_pix' is distinct from 'null'::jsonb then raise exception 'portal exposed entry Pix while cancellation is unresolved'; end if;
  select count(*) into v_count from public.portal_installment_pix_target(current_setting('qa.proof.portal_token'),2);
  if v_count<>0 then raise exception 'portal Pix target exposed a stale charge while cancellation is unresolved'; end if;

  v_overview:=public.customer_overview(current_setting('qa.payments.session'));
  select value into v_purchase from jsonb_array_elements(v_overview->'purchases') purchases(value)
    where value->>'sale_id'=current_setting('qa.proof.sale');
  if not (v_purchase->>'payment_update_pending')::boolean or (v_purchase->>'payment_review_pending')::boolean then
    raise exception 'customer app did not report the retained charge update';
  end if;
  if v_purchase->'entry_pix' is distinct from 'null'::jsonb then raise exception 'customer app exposed entry Pix while cancellation is unresolved'; end if;
  select count(*) into v_count from public.customer_installment_pix_target(current_setting('qa.payments.session'),current_setting('qa.proof.sale')::uuid,2);
  if v_count<>0 then raise exception 'customer app Pix target exposed a stale charge while cancellation is unresolved'; end if;
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.payments.owner'),'role','service_role')::text,true);
set local role service_role;
select public.release_sale_payment_creation(current_setting('qa.proof.reservation')::uuid);
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','anon')::text,true);
set local role anon;
do $$declare v_portal jsonb; v_count integer; begin
  v_portal:=public.portal_view(current_setting('qa.proof.portal_token'));
  if (v_portal->>'payment_update_pending')::boolean then raise exception 'portal update state remained after claim release'; end if;
  select count(*) into v_count from public.portal_installment_pix_target(current_setting('qa.proof.portal_token'),2);
  if v_count<>1 then raise exception 'an unaffected charge was not restored after claim release'; end if;
end$$;
reset role;

