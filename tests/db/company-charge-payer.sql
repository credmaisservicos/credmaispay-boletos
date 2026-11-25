-- requires: company-contracts.sql
do $$
declare
  v_sale uuid := current_setting('qa.company_contract.sale')::uuid;
  v_store uuid := current_setting('qa.company_contract.store')::uuid;
  v_owner uuid := current_setting('qa.company_contract.owner')::uuid;
  v_company text := current_setting('qa.company_contract.cnpj');
  v_installment uuid;
  v_agreement uuid;
  v_agreement_installment uuid;
  v_fee uuid;
  v_topup uuid;
  v_reference text;
  v_context jsonb;
  v_pending_app uuid;
  v_pending uuid;
  v_blocked boolean;
  v_operation jsonb;
begin
  if has_function_privilege('authenticated', 'public.charge_payer_context(text,boolean)', 'execute')
    or has_function_privilege('anon', 'public.charge_payer_context(text,boolean)', 'execute')
    or not has_function_privilege('service_role', 'public.charge_payer_context(text,boolean)', 'execute') then
    raise exception 'company charge resolution must be service-only';
  end if;
  select id into strict v_installment from public.installments where sale_id = v_sale;
  insert into public.agreements (store_id, sale_id, original_cents, late_charges_cents, discount_cents, total_cents,
    entry_cents, installment_count, store_share_cents, created_by)
  values (v_store, v_sale, 15000, 0, 0, 15000, 0, 1, 0, v_owner) returning id into v_agreement;
  insert into public.agreement_installments (store_id, agreement_id, number, due_on, amount_cents)
  values (v_store, v_agreement, 1, current_date + 30, 15000) returning id into v_agreement_installment;
  insert into public.store_fees (store_id, reference_month, due_on, amount_cents)
  values (v_store, date_trunc('month', current_date)::date, current_date + 7, 100) returning id into v_fee;
  insert into public.store_credit_topups (store_id, amount_cents, created_by)
  values (v_store, 5000, v_owner) returning id into v_topup;

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  foreach v_reference in array array[
    'installment:' || v_installment, 'agreement_installment:' || v_agreement_installment,
    'entry:' || v_sale, 'payoff:' || v_sale, 'bundle:' || v_sale, 'pix-auto-entry:' || v_sale
  ] loop
    v_context := public.charge_payer_context(v_reference);
    if v_context->>'store_id' is distinct from v_store::text
      or v_context->'company_payer'->>'document' is distinct from v_company
      or v_context->'company_payer'->>'name' is distinct from 'Transportadora QA Ltda' then
      raise exception 'signed company was not selected for %', split_part(v_reference, ':', 1);
    end if;
  end loop;
  foreach v_reference in array array['fee:' || v_fee, 'topup:' || v_topup] loop
    v_context := public.charge_payer_context(v_reference);
    if v_context->>'store_id' is distinct from v_store::text or v_context->'company_payer' is distinct from 'null'::jsonb then
      raise exception 'company debtor leaked into seller charges';
    end if;
  end loop;
  v_context := public.charge_payer_context('entry:' || v_sale, true);
  if v_context->>'store_id' is distinct from v_store::text or v_context->'company_payer' is distinct from 'null'::jsonb
    or public.charge_payer_context('installment:' || v_installment, true) is not null then
    raise exception 'seller-paid exception must apply to entry only';
  end if;

  foreach v_reference in array array['installments', 'agreement_installments'] loop
    v_blocked := false;
    begin
      execute format('update public.%I set boleto_url=$1, digitable_line=$2 where id=$3', v_reference)
        using 'https://example.invalid/manual', repeat('0',47),
          case v_reference when 'installments' then v_installment else v_agreement_installment end;
    exception when invalid_parameter_value then
      if sqlerrm <> 'company boleto requires a verified Asaas charge' then raise; end if;
      v_blocked := true;
    end;
    if not v_blocked then raise exception 'company boleto attachment accepted an unverified URL'; end if;
  end loop;
  begin
    v_operation := public.claim_asaas_operation(v_store, 'sandbox', 'charge', 'company-boleto',
      'installment:' || v_installment, repeat('a',64), 15000, 'BOLETO', 'company-boleto');
    update public.asaas_operations set state = 'created', customer_id = 'cus_company_qa', remote_id = 'pay_company_qa'
    where id = (v_operation->>'id')::uuid;
    perform public.attach_asaas_boleto('installment', v_installment, 'asaas:sandbox:pay_company_qa',
      'https://www.asaas.com/b/pdf/qa', repeat('1',47), 15000, null, now() + interval '1 day');
    if not exists (select 1 from public.installments where id = v_installment
      and provider_charge_id = 'asaas:sandbox:pay_company_qa' and boleto_url is not null) then
      raise exception 'provider-authoritative company boleto was not attached';
    end if;
    -- Retire the synthetic charge before the cancellation case below.
    raise exception 'rollback synthetic attachment' using errcode = 'P1000';
  exception when sqlstate 'P1000' then null;
  end;

  set constraints sales_create_contract, sales_zz_require_contract deferred;
  insert into public.applications (request_key, store_id, customer_id, proposed_sale_amount_cents, proposed_entry_cents,
    proposed_installment_count, proposed_installment_cents, proposed_first_due_on, created_by, consent_at, buyer_company)
  select gen_random_uuid(), a.store_id, a.customer_id, 15000, 1000, 1, 14000, current_date + 30,
    a.created_by, now(), a.buyer_company
  from public.applications a join public.sales s on s.application_id = a.id where s.id = v_sale
  returning id into strict v_pending_app;
  update public.applications a set company_rep_verification = original.company_rep_verification
  from public.applications original join public.sales s on s.application_id = original.id
  where a.id = v_pending_app and s.id = v_sale;
  insert into public.sales (store_id, application_id, sale_amount_cents, entry_cents, installment_count,
    installment_cents, total_installments_cents, created_by)
  values (v_store, v_pending_app, 15000, 1000, 1, 14000, 14000, v_owner) returning id into v_pending;
  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents)
  values (v_store, v_pending, 1, current_date + 30, 14000);
  set constraints sales_create_contract, sales_zz_require_contract immediate;

  if public.charge_payer_context('entry:' || v_pending) is not null
    or public.charge_payer_context('entry:' || v_pending, true) is not null
    or public.charge_payer_context('pix-auto-entry:' || v_pending) is not null then
    raise exception 'unsigned company contract exposed a payment context';
  end if;
  v_blocked := false;
  begin
    perform public.claim_asaas_operation(v_store, 'sandbox', 'authorization', 'company-pending',
      'pix-auto-entry:' || v_pending, repeat('a',64), 1000, null, 'company-pending');
  exception when invalid_parameter_value then
    if sqlerrm <> 'company payment requires an active sale and accepted contract evidence' then raise; end if;
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'unsigned company contract permitted an Asaas authorization claim'; end if;

  set local role service_role;
  perform public.reserve_sale_cancellation(v_sale);
  update public.sales set status = 'cancelled' where id = v_sale;
  reset role;
  if public.charge_payer_context('installment:' || v_installment) is not null then
    raise exception 'cancelled company sale exposed a payment context';
  end if;
  v_blocked := false;
  begin
    perform public.claim_asaas_operation(v_store, 'sandbox', 'charge', 'company-cancelled',
      'installment:' || v_installment, repeat('a',64), 15000, 'BOLETO', 'company-cancelled');
  exception when invalid_parameter_value then
    if sqlerrm <> 'sale is not accepting new charges' then raise; end if;
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'company claim was accepted after cancellation'; end if;
end;
$$;
