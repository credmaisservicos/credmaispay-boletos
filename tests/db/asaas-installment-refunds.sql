-- requires: contract-consent-payment-settlement.sql
do $$
declare
  v_other uuid:=gen_random_uuid();
  v_finance uuid:=current_setting('qa.contract_payment.finance')::uuid;
  v_installment uuid:=current_setting('qa.contract_payment.installment')::uuid;
  v_sale uuid:=current_setting('qa.contract_payment.sale')::uuid;
  v_store uuid:=current_setting('qa.contract_payment.store')::uuid;
  v_payment uuid:=current_setting('qa.contract_payment.event')::uuid;
  v_charge text:=current_setting('qa.contract_payment.charge_id');
  v_next_charge text:='asaas:production:pay_'||replace(gen_random_uuid()::text,'-','');
  v_key text:='qa-refund-'||gen_random_uuid()::text;
  v_dispute uuid;
  v_refund uuid;
  v_request uuid;
  v_before timestamptz;
  v_month date:=date_trunc('month',now() at time zone 'America/Sao_Paulo')::date;
  v_previous_month date:=(date_trunc('month',now() at time zone 'America/Sao_Paulo')-interval '1 month')::date;
  v_closing_before jsonb;
  v_closing_after jsonb;
  v_contract_hash text;
  v_payouts integer;
  v_reserved jsonb;
  v_claims jsonb:=jsonb_build_object('role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
begin
  insert into auth.users(id,email) values(v_other,v_other||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_other,'operator','finance');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
    values(gen_random_uuid(),v_other,'verified','totp',now(),now());
  update public.platform_settings set dual_approval_limit_cents=null where singleton;
  v_before:=(v_previous_month+time '12:00') at time zone 'America/Sao_Paulo';
  update public.installments set paid_at=v_before where id=v_installment;
  update public.provider_webhook_events set provider_paid_at=v_before where id=v_payment;
  select accepted_sha256 into v_contract_hash from public.sale_contracts where sale_id=v_sale;
  select count(*) into v_payouts from public.store_payouts where sale_id=v_sale;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  perform public.record_asaas_payment_review(v_key||'-dispute',v_charge,'asaas:PAYMENT_CHARGEBACK_DISPUTE',5000);
  perform public.record_asaas_payment_review(v_key||'-full',v_charge,'asaas:PAYMENT_REFUNDED',5000);
  select id into v_dispute from public.provider_webhook_events where provider='asaas' and event_id=v_key||'-dispute';
  select id into v_refund from public.provider_webhook_events where provider='asaas' and event_id=v_key||'-full';
  reset role;
  if not exists(select 1 from private.reconciliation_items() r where r.ref=v_dispute::text) then
    raise exception 'an unconfirmed full refund closed a dispute';
  end if;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_finance))::text,true);
  set local role authenticated;
  v_closing_before:=public.monthly_closing(v_previous_month);
  begin
    perform public.record_external_reconciliation('payment_problem',v_dispute::text,
      'asaas:PAYMENT_CHARGEBACK_DISPUTE','verified_no_movement','Tentativa de fechar disputa','Extrato QA');
    raise exception 'operator closed a pending dispute';
  exception when sqlstate '22023' then null;
  end;
  if public.reopen_asaas_refunded_installment(v_dispute,5000,'Pedido QA') is distinct from 'unavailable'
    or public.reopen_asaas_refunded_installment(v_refund,5000,'Pedido QA') is distinct from 'amount_unconfirmed' then
    raise exception 'an unconfirmed or disputed charge could be reopened';
  end if;
  reset role;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  perform public.record_asaas_payment_review(v_key||'-full',v_charge,'asaas:PAYMENT_REFUNDED',5000,5000);
  reset role;
  if exists(select 1 from private.reconciliation_items() r where r.ref=v_dispute::text) then
    raise exception 'a dispute remained in progress after confirmed full refund';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_finance))::text,true);
  set local role authenticated;
  if public.reopen_asaas_refunded_installment(v_refund,5000,'Pedido QA') is distinct from 'awaiting_second' then
    raise exception 'the configured null threshold bypassed the mandatory second approval';
  end if;
  select id into v_request from public.pending_asaas_refund_approvals(array[v_refund]) where requested_by_me;
  if v_request is null or public.reopen_asaas_refunded_installment(v_refund,5000,'Próprio aval QA',v_request) is distinct from 'own_request'
    or (select status from public.installments where id=v_installment)<>'paid' then
    raise exception 'the requester reached the ledger without a second approval';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_other))::text,true);
  if public.reopen_asaas_refunded_installment(v_refund,4900,'Valor alterado QA',v_request) is distinct from 'amount_unconfirmed'
    or public.reopen_asaas_refunded_installment(v_refund,5000,'Segundo aval QA',v_request) is distinct from 'approved' then
    raise exception 'independent reviewer changed the amount or could not approve the original';
  end if;
  reset role;

  if not exists(select 1 from private.asaas_installment_refunds r where r.refund_event_id=v_refund and r.payment_event_id=v_payment
      and r.approval_id=v_request and r.refund_cents=5000 and (r.original_settlement->>'paid_at')::timestamptz=v_before
      and r.original_settlement->>'charge_id'=v_charge)
    or not exists(select 1 from public.installments where id=v_installment and amount_cents=5000 and contract_amount_cents=5000
      and status='scheduled' and paid_at is null and provider_charge_id is null and pix_copy_paste is null and boleto_url is null)
    or not exists(select 1 from public.bank_charge_history where charge_id=v_charge and target_id=v_installment)
    or not exists(select 1 from public.sale_contracts where sale_id=v_sale and accepted_sha256=v_contract_hash)
    or (select count(*) from public.store_payouts where sale_id=v_sale)<>v_payouts then
    raise exception 'full refund lost original evidence, repayout protection or reopened collectable balance';
  end if;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.record_provider_payment('asaas',v_key||'-retry',v_charge,5000,now()) is distinct from 'duplicate' then
    raise exception 'an original payment replay returned after the refund';
  end if;
  update public.installments set provider_charge_id=v_next_charge where id=v_installment;
  if public.record_provider_payment('asaas',v_key||'-new-payment',v_next_charge,5000,now()) is distinct from 'installment_paid' then
    raise exception 'the replacement payment did not settle';
  end if;
  perform public.record_asaas_payment_review(v_key||'-won-pending',v_next_charge,'asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL',5000);
  select id into v_dispute from public.provider_webhook_events where provider='asaas' and event_id=v_key||'-won-pending';
  reset role;
  update public.provider_webhook_events set received_at=now()-interval '1 second' where id=v_dispute;
  if not exists(select 1 from private.reconciliation_items() r where r.ref=v_dispute::text) then
    raise exception 'chargeback left review while waiting for the acquirer';
  end if;
  set local role service_role;
  if public.record_provider_payment('asaas',v_key||'-won-received',v_next_charge,5000,now()) is distinct from 'duplicate' then
    raise exception 'chargeback win tried to settle the same value again';
  end if;
  insert into public.asaas_webhook_log(event_id,event_type,remote_id,processed_at,outcome)
    values(v_key||'-won-received','PAYMENT_RECEIVED',split_part(v_next_charge,':',3),now(),'duplicate');
  reset role;
  if exists(select 1 from private.reconciliation_items() r where r.ref=v_dispute::text) then
    raise exception 'chargeback remained in review after a verified provider receipt';
  end if;
  set local role service_role;
  perform public.record_asaas_payment_review(v_key||'-partial',v_next_charge,'asaas:PAYMENT_PARTIALLY_REFUNDED',5000,1250);
  select id into v_refund from public.provider_webhook_events where provider='asaas' and event_id=v_key||'-partial';
  reset role;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_finance))::text,true);
  set local role authenticated;
  if public.reopen_asaas_refunded_installment(v_refund,1250,'Pedido parcial QA') is distinct from 'awaiting_second' then
    raise exception 'partial refund did not request second approval';
  end if;
  select id into v_request from public.pending_asaas_refund_approvals(array[v_refund]) where amount_cents=1250;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_other))::text,true);
  if public.reopen_asaas_refunded_installment(v_refund,1250,'Aval parcial QA',v_request) is distinct from 'approved' then
    raise exception 'partial refund was not approved independently';
  end if;
  v_closing_after:=public.monthly_closing(v_previous_month);
  if (v_closing_after->>'installments_cents') is distinct from (v_closing_before->>'installments_cents')
    or (v_closing_after->>'installments_count') is distinct from (v_closing_before->>'installments_count')
    or (v_closing_after->>'asaas_refunds_cents')::bigint is distinct from 0
    or (public.monthly_closing(v_month)->>'asaas_refunds_cents')::bigint is distinct from 6250
    or (select received_cents from public.monthly_closing_by_store(v_month) where store_id=v_store) is distinct from -1250
    or (select received_cents from public.monthly_closing_by_store(v_previous_month) where store_id=v_store) is distinct from 5000 then
    raise exception 'the closing did not preserve the recorded receipts and post refund debits in the approval month';
  end if;
  reset role;
  if not exists(select 1 from public.installments where id=v_installment and amount_cents=1250 and contract_amount_cents=5000
    and status='scheduled' and paid_at is null and provider_charge_id is null)
    or (select upto_cents from private.installment_principal_range(v_installment))<>5000
    or exists(select 1 from private.sale_payoff_items(v_sale,current_date))
    or exists(select 1 from private.reconciliation_items() r where r.ref=v_refund::text) then
    raise exception 'partial refund overcharged the debt, changed the original principal or allowed an unclear early payoff';
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_reserved:=public.reserve_installment_pix(v_installment);
  if (v_reserved->>'amount_cents')::integer is distinct from 1250 or v_reserved->>'previous_charge_id' is not null then
    raise exception 'new Pix did not quote the exact remaining installment amount: %',v_reserved;
  end if;
  reset role;
end;
$$;
