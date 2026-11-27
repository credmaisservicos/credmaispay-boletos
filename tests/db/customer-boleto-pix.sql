-- requires: payment-method-exclusivity.sql
update public.agreements set status='active' where id=current_setting('qa.payments.agreement')::uuid;

insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,
  amount_cents,billing_type,external_reference,remote_id,state)
select current_setting('qa.payments.store')::uuid,'sandbox','charge','qa-boleto-pix-'||fixture.kind,
  fixture.kind||':'||fixture.item_id,repeat('a',64),5000,'BOLETO','cmp-qa-boleto-pix-'||fixture.kind,fixture.remote_id,'created'
from (values
  ('installment',current_setting('qa.payments.installment'),'pay_qa_shared_boleto'),
  ('agreement_installment',current_setting('qa.payments.agreement_item'),'pay_qa_shared_agreement')
) fixture(kind,item_id,remote_id);

set local role service_role;
select public.attach_asaas_boleto('installment',current_setting('qa.payments.installment')::uuid,
  'asaas:sandbox:pay_qa_shared_boleto','https://example.invalid/boleto-a',null,5000,'QA-PIX-BOLETO',now()+interval '1 hour');
select public.attach_asaas_boleto('agreement_installment',current_setting('qa.payments.agreement_item')::uuid,
  'asaas:sandbox:pay_qa_shared_agreement','https://example.invalid/boleto-b',null,5000,'QA-PIX-ACORDO',now()+interval '2 hours');
reset role;

set local role anon;
do $$declare v_sale uuid := current_setting('qa.payments.sale')::uuid; v_token text := current_setting('qa.payments.session'); begin
  if public.customer_boleto_pix(v_token,v_sale,1,false,'sandbox') is distinct from jsonb_build_object(
    'copyPaste','QA-PIX-BOLETO','expiresAt',now()+interval '1 hour','amountCents',5000)
    or public.customer_boleto_pix(v_token,v_sale,1,true,'sandbox')->>'copyPaste' is distinct from 'QA-PIX-ACORDO' then
    raise exception 'the original Asaas boleto Pix was not returned';
  end if;
  if public.customer_boleto_pix(repeat('X',43),v_sale,1,false,'sandbox') is not null
    or public.customer_boleto_pix(v_token,gen_random_uuid(),1,false,'sandbox') is not null
    or public.customer_boleto_pix(v_token,v_sale,1,false,'production') is not null
    or public.customer_boleto_pix(v_token,v_sale,2,false,'sandbox') is not null then
    raise exception 'an unrelated session, sale, installment, or environment received a Pix';
  end if;
end $$;
reset role;

update public.installments set pix_expires_at=now()-interval '1 minute'
where id=current_setting('qa.payments.installment')::uuid;
update public.asaas_operations set state='closed' where remote_id='pay_qa_shared_agreement';
set local role anon;
do $$declare v_sale uuid := current_setting('qa.payments.sale')::uuid; v_token text := current_setting('qa.payments.session'); begin
  if public.customer_boleto_pix(v_token,v_sale,1,false,'sandbox') is not null
    or public.customer_boleto_pix(v_token,v_sale,1,true,'sandbox') is not null then
    raise exception 'expired QR or closed Asaas operation was returned';
  end if;
end $$;
reset role;

update public.installments set pix_expires_at=now()+interval '1 hour'
where id=current_setting('qa.payments.installment')::uuid;
insert into public.sale_payment_creations(sale_id,kind,expires_at)
values(current_setting('qa.payments.sale')::uuid,'payment_proof',now()+interval '5 minutes');
set local role anon;
do $$begin
  if public.customer_boleto_pix(current_setting('qa.payments.session'),current_setting('qa.payments.sale')::uuid,1,false,'sandbox') is not null then
    raise exception 'Pix was returned while a payment review was pending';
  end if;
end $$;
reset role;
