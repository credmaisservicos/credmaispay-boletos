-- requires: payment-method-exclusivity.sql
-- Run in the disposable SQL fixture database after all migrations.

select set_config('qa.paylink.token', translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_'), true);
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.payments.owner'), 'role', 'service_role')::text, true);
set local role service_role;

delete from public.sale_payment_creations where sale_id = current_setting('qa.payments.sale')::uuid;
update public.customer_requests set status = 'closed' where sale_id = current_setting('qa.payments.sale')::uuid and kind = 'comprovante' and status = 'open';
update public.installments set boleto_url = null, digitable_line = null, provider_charge_id = null, pix_copy_paste = null, pix_expires_at = null
where sale_id = current_setting('qa.payments.sale')::uuid;
update public.agreements set status = 'active' where id = current_setting('qa.payments.agreement')::uuid;
update public.agreement_installments set boleto_url = null, digitable_line = null, pix_charge_id = null, pix_copy_paste = null, pix_expires_at = null
where id = current_setting('qa.payments.agreement_item')::uuid;

insert into public.payment_links(store_id, sale_id, token_hash, purpose, expires_at)
values(current_setting('qa.payments.store')::uuid, current_setting('qa.payments.sale')::uuid,
  encode(extensions.digest(current_setting('qa.paylink.token'), 'sha256'), 'hex'), 'reminder', now() + interval '1 day');
reset role;

set local role anon;
do $$ declare v_view jsonb; begin
  v_view := public.pay_link_view(current_setting('qa.paylink.token'));
  if public.pay_link_bundle(current_setting('qa.paylink.token'), array[1,2]) is null then
    raise exception 'fixture does not offer an eligible bundle before the pause';
  end if;
  if v_view #>> '{installments,0,bundle_eligible}' is distinct from 'true'
    or v_view #>> '{installments,1,bundle_eligible}' is distinct from 'true' then
    raise exception 'public view did not mark the two payable installments eligible for a bundle';
  end if;
  if public.pay_link_view(repeat('B', 43)) is not null then raise exception 'unknown token returned a payment view'; end if;
end $$;
reset role;

-- Instructions exist before the pause: no new charge may be written while a proof is in review (guard trigger).
set local role service_role;
update public.installments set boleto_url = 'https://example.invalid/regular-pay-link-qa', digitable_line = '11111111111111111111'
where id = current_setting('qa.payments.installment')::uuid;
update public.installments set provider_charge_id = 'asaas:production:pay_public_link_qa', pix_copy_paste = 'public-link-test-pix', pix_expires_at = now() + interval '1 day'
where sale_id = current_setting('qa.payments.sale')::uuid and installment_number = 2;
update public.agreement_installments set boleto_url = 'https://example.invalid/agreement-pay-link-qa', digitable_line = '22222222222222222222'
where id = current_setting('qa.payments.agreement_item')::uuid;
reset role;

set local role service_role;
insert into public.sale_payment_creations(sale_id, kind, expires_at)
values (current_setting('qa.payments.sale')::uuid, 'payment_proof', now() + interval '15 minutes');

do $$ begin
  if (public.complete_installment_pix('installment', current_setting('qa.payments.installment')::uuid)->>'unavailable') is distinct from 'true'
    or (public.complete_installment_pix('agreement_installment', current_setting('qa.payments.agreement_item')::uuid)->>'unavailable') is distinct from 'true' then
    raise exception 'individual Pix completions did not recheck the active proof reservation';
  end if;
end $$;
reset role;

set local role anon;
do $$ begin
  if public.pay_link_bundle(current_setting('qa.paylink.token'), array[1,2]) is not null then
    raise exception 'public bundle returned a quote during charge update';
  end if;
  if public.customer_installment_bundle(current_setting('qa.payments.session'), current_setting('qa.payments.sale')::uuid, array[1,2]) is not null then
    raise exception 'customer bundle returned a quote during charge update';
  end if;
end $$;
reset role;

set local role anon;
do $$ declare v_view jsonb; begin
  v_view := public.pay_link_view(current_setting('qa.paylink.token'));
  if v_view->>'payment_paused' is distinct from 'true' or coalesce((v_view->>'open_cents')::bigint, 0) <= 0 then
    raise exception 'public view did not retain its balance while paused';
  end if;
  if jsonb_array_length(v_view->'installments') <> 2 or jsonb_array_length(v_view->'agreement_installments') <> 1
    or v_view #>> '{installments,0,boleto_url}' is not null or v_view #>> '{installments,0,digitable_line}' is not null
    or v_view #>> '{agreement_installments,0,boleto_url}' is not null or v_view #>> '{agreement_installments,0,digitable_line}' is not null
    or v_view #>> '{installments,0,bundle_eligible}' is distinct from 'false'
    or v_view #>> '{installments,1,bundle_eligible}' is distinct from 'false' then
    raise exception 'public view retained an instruction during charge update';
  end if;
end $$;
reset role;

set local role service_role;
insert into public.customer_requests(cpf, customer_name, store_id, sale_id, kind, message)
select c.cpf, c.full_name, c.store_id, current_setting('qa.payments.sale')::uuid, 'comprovante', 'Comprovante fictício do link QA'
from public.customers c where c.id = current_setting('qa.payments.customer')::uuid;
delete from public.sale_payment_creations where sale_id = current_setting('qa.payments.sale')::uuid;
reset role;

set local role anon;
do $$ declare v_view jsonb; begin
  v_view := public.pay_link_view(current_setting('qa.paylink.token'));
  if v_view->>'payment_paused' is distinct from 'true'
    or v_view #>> '{installments,0,boleto_url}' is not null or v_view #>> '{agreement_installments,0,digitable_line}' is not null then
    raise exception 'public view resumed while the proof was still in review';
  end if;
end $$;
reset role;

set local role service_role;
insert into public.sale_payment_creations(sale_id, kind, expires_at)
values (current_setting('qa.payments.sale')::uuid, 'payment_proof', now() + interval '15 minutes');
update public.customer_requests set status = 'closed'
where sale_id = current_setting('qa.payments.sale')::uuid and message = 'Comprovante fictício do link QA';
delete from public.sale_payment_creations where sale_id = current_setting('qa.payments.sale')::uuid;
reset role;

set local role anon;
do $$ declare v_view jsonb; begin
  v_view := public.pay_link_view(current_setting('qa.paylink.token'));
  if v_view->>'payment_paused' is distinct from 'false'
    or v_view #>> '{installments,0,boleto_url}' is distinct from 'https://example.invalid/regular-pay-link-qa'
    or v_view #>> '{installments,0,has_boleto_charge}' is distinct from 'true'
    or v_view #>> '{agreement_installments,0,digitable_line}' is distinct from '22222222222222222222' then
    raise exception 'the same valid link did not resume after charge update';
  end if;
  if v_view #>> '{installments,0,bundle_eligible}' is distinct from 'false'
    or v_view #>> '{installments,1,bundle_eligible}' is distinct from 'false'
    or public.pay_link_bundle(current_setting('qa.paylink.token'), array[1,2]) is not null then
    raise exception 'a boleto or active individual Pix was accepted for a public bundle';
  end if;
  if v_view::text like '%public-link-test-pix%' then raise exception 'the public view returned an individual Pix code'; end if;
end $$;
reset role;

