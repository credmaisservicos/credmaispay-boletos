-- requires: payment-method-exclusivity.sql

do $$
declare
  v_second_sale uuid := gen_random_uuid();
  v_second_app uuid := gen_random_uuid();
  v_second_item uuid := gen_random_uuid();
  v_store uuid := current_setting('qa.payments.store')::uuid;
  v_owner uuid := current_setting('qa.payments.owner')::uuid;
begin
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_second_app,gen_random_uuid(),v_store,current_setting('qa.payments.customer')::uuid,5000,0,1,5000,current_date,v_owner,now());
  insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
  values(v_second_sale,v_store,v_second_app,5000,0,1,5000,5000,v_owner);
  insert into public.sale_contracts(store_id,sale_id,template_version,body,body_sha256)
  values(v_store,v_second_sale,1,'Receipt QA contract',encode(extensions.digest('Receipt QA contract','sha256'),'hex'))
  on conflict(sale_id) do nothing;
  update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Receipt QA',accepted_sha256=body_sha256,
    accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
  where sale_id=v_second_sale and status='pending';
  insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at,paid_amount_cents)
  values(v_second_item,v_store,v_second_sale,1,current_date,5000,'paid',now(),5000);
  insert into public.payment_links(store_id,sale_id,token_hash,purpose,expires_at)
  select v_store, fixture.sale_id, encode(extensions.digest(fixture.token,'sha256'),'hex'),'reminder',fixture.expires_at
  from (values
    (current_setting('qa.payments.sale')::uuid, repeat('E',43), now()+interval '1 day'),
    (current_setting('qa.payments.sale')::uuid, repeat('F',43), now()-interval '1 day'),
    (v_second_sale, repeat('G',43), now()+interval '1 day')
  ) fixture(sale_id,token,expires_at);
  perform set_config('qa.payments.receipt_foreign_item',v_second_item::text,true);
end;
$$;

update public.installments set status='paid',paid_at=now()-interval '2 hours',paid_amount_cents=5123
where id=current_setting('qa.payments.installment')::uuid;
update public.installments set status='paid',paid_at=now()-interval '3 hours',paid_amount_cents=null
where id=current_setting('qa.payments.installment2')::uuid;
update public.agreement_installments set status='paid',paid_at=now()-interval '1 hour',paid_amount_cents=5456
where id=current_setting('qa.payments.agreement_item')::uuid;

set local role anon;
do $$
declare
  v_token text := repeat('E',43);
  v_item uuid := current_setting('qa.payments.installment')::uuid;
  v_agreement_item uuid := current_setting('qa.payments.agreement_item')::uuid;
  v_list jsonb := public.pay_link_receipts(v_token);
  v_one jsonb := public.pay_link_receipts(v_token,v_item,'parcela');
begin
  if v_list->>'status' is distinct from 'ok' or jsonb_array_length(v_list->'receipts') is distinct from 2
    or v_list#>>'{receipts,0,item_id}' is distinct from v_agreement_item::text
    or v_list#>>'{receipts,0,paid_amount_cents}' is distinct from '5456'
    or v_one->'receipts' is distinct from jsonb_build_array(jsonb_build_object(
      'item_id',v_item,'kind','parcela','number',1,'is_entry',false,
      'paid_amount_cents',5123,'paid_at',now()-interval '2 hours')) then
    raise exception 'link receipt must be projected from exact confirmed amount and payment time: % %',v_list,v_one;
  end if;
  if public.pay_link_receipts(repeat('G',43))#>>'{receipts,0,item_id}' is distinct from current_setting('qa.payments.receipt_foreign_item')
    or public.pay_link_receipts(v_token,current_setting('qa.payments.receipt_foreign_item')::uuid,'parcela')->'receipts' is distinct from '[]'::jsonb
    or public.pay_link_receipts(v_token,current_setting('qa.payments.installment2')::uuid,'parcela')->'receipts' is distinct from '[]'::jsonb
    or public.pay_link_receipts(v_token,v_item,'acordo')->'receipts' is distinct from '[]'::jsonb
    or public.pay_link_receipts(v_token,v_item,null) is not null
    or public.pay_link_receipts(repeat('F',43)) is distinct from '{"status":"expired"}'::jsonb
    or public.pay_link_receipts(repeat('F',43),v_item,'parcela') is distinct from '{"status":"expired"}'::jsonb
    or public.pay_link_receipts(repeat('Z',43)) is not null
    or public.pay_link_receipts('short') is not null then
    raise exception 'receipt accepted an unrelated or incomplete payment or exposed expired link data';
  end if;
end;
$$;
reset role;

-- The link keeps receipts after the final settlement while all payment targets remain closed.
update public.sales set status='paid' where id=current_setting('qa.payments.sale')::uuid;
insert into public.installment_bundles(store_id,sale_id,amount_cents,installment_ids,items,charge_id,pix_copy_paste,charge_expires_at,status,paid_amount_cents,paid_at)
values(current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,10000,
  array[current_setting('qa.payments.installment')::uuid,current_setting('qa.payments.installment2')::uuid],
  '[{"installment_number":1,"pay_cents":5000},{"installment_number":2,"pay_cents":5000}]',
  'asaas:sandbox:pay_bundle_receipt','receipt-synthetic-pix',now(),'paid',10000,now());
set local role anon;
do $$
declare receipts jsonb:=public.pay_link_receipts(repeat('E',43));
begin
  if public.pay_link_view(repeat('E',43)) is not null
    or not exists(select 1 from jsonb_array_elements(receipts->'receipts') item
      where item->>'kind'='lote' and item->>'paid_amount_cents'='10000'
        and item->'items'='[{"number":1,"amount_cents":5000},{"number":2,"amount_cents":5000}]'::jsonb) then
    raise exception 'completed sale cannot expose payment targets and must retain its bundle receipt';
  end if;
end;
$$;
reset role;
