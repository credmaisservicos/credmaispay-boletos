-- requires: payment-method-exclusivity.sql
-- Isolated regression for regular and renegotiated installments; runner rolls this back.
select set_config('qa.pix.manual.portal_token',
  translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_'), true);
select set_config('qa.pix.manual.payment_token',
  translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_'), true);

select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('qa.payments.owner'), 'role', 'service_role')::text, true);
set local role service_role;

delete from public.sale_payment_creations where sale_id = current_setting('qa.payments.sale')::uuid;
update public.customer_requests set status = 'closed'
where sale_id = current_setting('qa.payments.sale')::uuid and kind = 'comprovante' and status = 'open';
update public.installment_bundles set status = 'replaced', charge_expires_at = now()
where sale_id = current_setting('qa.payments.sale')::uuid and status = 'open';
update public.sale_payoffs set status = 'replaced', charge_expires_at = now()
where sale_id = current_setting('qa.payments.sale')::uuid and status = 'open';
update public.installments set boleto_url = null, digitable_line = null,
  provider_charge_id = null, pix_copy_paste = null, pix_expires_at = null
where id = current_setting('qa.payments.installment')::uuid;
update public.agreements set status = 'active'
where id = current_setting('qa.payments.agreement')::uuid;
update public.agreement_installments set status = 'open', boleto_url = null, digitable_line = null,
  pix_charge_id = null, pix_copy_paste = null, pix_expires_at = null
where id = current_setting('qa.payments.agreement_item')::uuid;

insert into public.customer_portal_links(store_id, sale_id, token_hash, expires_at)
values(current_setting('qa.payments.store')::uuid, current_setting('qa.payments.sale')::uuid,
  encode(extensions.digest(current_setting('qa.pix.manual.portal_token'), 'sha256'), 'hex'), now() + interval '1 day');
insert into public.payment_links(store_id, sale_id, token_hash, purpose, expires_at)
values(current_setting('qa.payments.store')::uuid, current_setting('qa.payments.sale')::uuid,
  encode(extensions.digest(current_setting('qa.pix.manual.payment_token'), 'sha256'), 'hex'), 'reminder', now() + interval '1 day');
reset role;

-- Regular installment: either manual boleto field stops reserve and leaves no claim.
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('qa.payments.owner'), 'role', 'service_role')::text, true);
set local role service_role;
do $$declare
  r jsonb;
  v_claim uuid;
  v_sale uuid := current_setting('qa.payments.sale')::uuid;
  v_item uuid := current_setting('qa.payments.installment')::uuid;
begin
  update public.installments set boleto_url = 'https://example.invalid/manual-pix-guard', digitable_line = null where id = v_item;
  r := public.reserve_installment_pix(v_item);
  if not coalesce((r->>'unavailable')::boolean, false) then
    raise exception 'regular Pix reservation was offered when boleto_url exists: %', r;
  end if;
  if exists(select 1 from public.sale_payment_creations where sale_id = v_sale and kind = 'installment') then
    raise exception 'regular Pix claim was created despite a manual boleto_url';
  end if;

  update public.installments set boleto_url = null, digitable_line = '12345678901234567890' where id = v_item;
  r := public.reserve_installment_pix(v_item);
  if not coalesce((r->>'unavailable')::boolean, false) then
    raise exception 'regular Pix reservation was offered when digitable_line exists: %', r;
  end if;
  if exists(select 1 from public.sale_payment_creations where sale_id = v_sale and kind = 'installment') then
    raise exception 'regular Pix claim was created despite a manual digitable line';
  end if;

  update public.installments set boleto_url = null, digitable_line = null where id = v_item;
  r := public.reserve_installment_pix(v_item);
  v_claim := (r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'regular Pix reservation stopped working without a boleto: %', r; end if;
  r := public.reserve_installment_pix(v_item);
  if not coalesce((r->>'busy')::boolean, false) then
    raise exception 'second regular Pix reservation did not preserve the busy/idempotency guard';
  end if;
  perform public.release_sale_payment_creation(v_claim);
end$$;
reset role;

-- Agreement installment URL must remove it from every public Pix target.
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('qa.payments.owner'), 'role', 'service_role')::text, true);
set local role service_role;
update public.agreement_installments set boleto_url = 'https://example.invalid/agreement-pix-guard', digitable_line = null
where id = current_setting('qa.payments.agreement_item')::uuid;
reset role;

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$declare
  v_customer_count integer;
  v_portal_count integer;
  v_payment_count integer;
begin
  select count(*) into v_customer_count
  from public.customer_agreement_pix_target(current_setting('qa.payments.session'),
    current_setting('qa.payments.sale')::uuid, 1);
  select count(*) into v_portal_count
  from public.portal_agreement_pix_target(current_setting('qa.pix.manual.portal_token'), 1);
  select count(*) into v_payment_count
  from public.pay_link_agreement_pix_target(current_setting('qa.pix.manual.payment_token'), 1);
  if v_customer_count <> 0 or v_portal_count <> 0 or v_payment_count <> 0 then
    raise exception 'agreement Pix targets were offered with boleto_url (customer %, portal %, payment link %)',
      v_customer_count, v_portal_count, v_payment_count;
  end if;
end$$;
reset role;

-- A digitable line has the same exclusivity rule on renegotiated installments.
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('qa.payments.owner'), 'role', 'service_role')::text, true);
set local role service_role;
update public.agreement_installments set boleto_url = null, digitable_line = '98765432109876543210'
where id = current_setting('qa.payments.agreement_item')::uuid;
reset role;

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$declare
  v_customer_count integer;
  v_portal_count integer;
  v_payment_count integer;
begin
  select count(*) into v_customer_count
  from public.customer_agreement_pix_target(current_setting('qa.payments.session'),
    current_setting('qa.payments.sale')::uuid, 1);
  select count(*) into v_portal_count
  from public.portal_agreement_pix_target(current_setting('qa.pix.manual.portal_token'), 1);
  select count(*) into v_payment_count
  from public.pay_link_agreement_pix_target(current_setting('qa.pix.manual.payment_token'), 1);
  if v_customer_count <> 0 or v_portal_count <> 0 or v_payment_count <> 0 then
    raise exception 'agreement Pix targets were offered with a manual digitable line';
  end if;
end$$;
reset role;

-- Targets and final authorization remain available when there is no boleto.
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('qa.payments.owner'), 'role', 'service_role')::text, true);
set local role service_role;
update public.agreement_installments set boleto_url = null, digitable_line = null
where id = current_setting('qa.payments.agreement_item')::uuid;
reset role;

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$declare
  v_customer_count integer;
  v_portal_count integer;
  v_payment_count integer;
begin
  select count(*) into v_customer_count
  from public.customer_agreement_pix_target(current_setting('qa.payments.session'),
    current_setting('qa.payments.sale')::uuid, 1);
  select count(*) into v_portal_count
  from public.portal_agreement_pix_target(current_setting('qa.pix.manual.portal_token'), 1);
  select count(*) into v_payment_count
  from public.pay_link_agreement_pix_target(current_setting('qa.pix.manual.payment_token'), 1);
  if v_customer_count <> 1 or v_portal_count <> 1 or v_payment_count <> 1 then
    raise exception 'agreement Pix targets disappeared for a payable installment without a boleto';
  end if;
end$$;
reset role;

-- The service-only completion RPC also refuses both manual boleto representations.
select set_config('request.jwt.claims',
  jsonb_build_object('sub', current_setting('qa.payments.owner'), 'role', 'service_role')::text, true);
set local role service_role;
do $$declare
  r jsonb;
  v_item uuid := current_setting('qa.payments.agreement_item')::uuid;
begin
  update public.agreement_installments set boleto_url = 'https://example.invalid/agreement-pix-guard', digitable_line = null
  where id = v_item;
  r := public.complete_installment_pix('agreement_installment', v_item);
  if not coalesce((r->>'unavailable')::boolean, false) then
    raise exception 'agreement Pix authorization/reuse was allowed despite boleto_url: %', r;
  end if;

  update public.agreement_installments set boleto_url = null, digitable_line = '98765432109876543210'
  where id = v_item;
  r := public.complete_installment_pix('agreement_installment', v_item);
  if not coalesce((r->>'unavailable')::boolean, false) then
    raise exception 'agreement Pix authorization/reuse was allowed despite digitable_line: %', r;
  end if;

  update public.agreement_installments set boleto_url = null, digitable_line = null where id = v_item;
  r := public.complete_installment_pix('agreement_installment', v_item);
  if r is not null then
    raise exception 'agreement Pix completion changed for a payable installment without a charge';
  end if;
end$$;
reset role;