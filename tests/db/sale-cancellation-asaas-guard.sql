-- requires: payment-method-exclusivity.sql
-- Effective trigger guards and claim/cancellation lock ordering for tracked Asaas charges.
do $$
declare
  v_claim_guard text := regexp_replace(lower(pg_get_functiondef('private.guard_active_sale_asaas_operation()'::regprocedure)), '\s+', ' ', 'g');
  v_cancel_guard text := regexp_replace(lower(pg_get_functiondef('private.block_sale_cancellation_with_active_asaas_charges()'::regprocedure)), '\s+', ' ', 'g');
  v_reserve text := regexp_replace(lower(pg_get_functiondef('public.reserve_sale_cancellation(uuid,uuid)'::regprocedure)), '\s+', ' ', 'g');
begin
  if position('for update of s' in v_claim_guard) = 0
     or position('v_status is distinct from ''active''' in v_claim_guard) = 0 then
    raise exception 'active Asaas charge claims must lock and validate the sale';
  end if;
  if position('o.state in (''creating'', ''created'', ''uncertain'')' in v_cancel_guard) = 0
     or position('agreement_installment:' in v_cancel_guard) = 0
     or position('sale_has_active_asaas_charge' in v_cancel_guard) = 0 then
    raise exception 'sale cancellation must reject all active Asaas charge operations';
  end if;
  if position('from public.pix_automatic_authorizations a' in v_cancel_guard) = 0
     or position('a.status in (''created'', ''active'')' in v_cancel_guard) = 0
     or position('sale_has_active_pix_automatic_authorization' in v_cancel_guard) = 0 then
    raise exception 'sale cancellation must reject live Pix Automatic authorizations';
  end if;
  if position('sale_payment_creations c' in v_reserve) = 0
     or position('c.expires_at > v_now' in v_reserve) = 0 then
    raise exception 'sale cancellation must wait for an in-flight payment creation';
  end if;
  if position('for update' in v_reserve) = 0
     or position('private.operator_can(''finance'')' in v_reserve) = 0
     or position('interval ''10 minutes''' in v_reserve) = 0
     or position('private.sale_cancel_blocker' in v_reserve) = 0 then
    raise exception 'cancellation reservation must be authorized, serialized and recoverable';
  end if;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'asaas_operations' and t.tgname = 'guard_active_sale_asaas_operation' and not t.tgisinternal
  ) or not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'sales' and t.tgname = 'block_sale_cancellation_with_active_asaas_charges' and not t.tgisinternal
  ) then
    raise exception 'Asaas charge/cancellation guards are not attached';
  end if;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'pix_automatic_authorizations'
      and t.tgname = 'guard_active_sale_pix_automatic_authorization' and not t.tgisinternal
  ) then
    raise exception 'Pix Automatic authorization claim is not serialized with cancellation';
  end if;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'store_payouts' and t.tgname = 'block_payout_during_sale_cancellation' and not t.tgisinternal
  ) or not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'sale_cancellation_requests' and t.tgname = 'block_reject_during_sale_cancellation' and not t.tgisinternal
  ) then
    raise exception 'payout and request decisions must respect cancellation reservations';
  end if;
  if not has_function_privilege('authenticated', 'public.reserve_sale_cancellation(uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'public.reserve_sale_cancellation(uuid,uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.reserve_sale_cancellation(uuid,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.release_sale_cancellation(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.release_sale_cancellation(uuid)', 'execute') then
    raise exception 'sale cancellation reservation grants changed';
  end if;
end;
$$;

select 'QA_SALE_CANCELLATION_ASAAS_GUARD_PASS';

do $$
declare
  v_finance uuid:=gen_random_uuid();
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_installment uuid:=current_setting('qa.payments.installment2')::uuid;
  v_charge uuid;
begin
  insert into auth.users(id,email) values(v_finance,v_finance||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_finance,'operator','finance');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
    values(gen_random_uuid(),v_finance,'verified','totp',now(),now());
  update public.agreements set status='cancelled' where sale_id=v_sale;
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,
    billing_type,external_reference,remote_id,state)
    values(v_store,'sandbox','charge','direct-cancel-qa','installment:'||v_installment,repeat('c',64),5000,
      'BOLETO','cmp-direct-cancel-qa','pay_direct_cancel_qa','created') returning id into v_charge;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_finance,
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
  set local role authenticated;
  perform public.reserve_sale_cancellation(v_sale,null);
  begin
    perform public.cancel_sale(v_sale,'Cancelamento simulado QA');
    raise exception 'direct cancellation bypassed the provider charge';
  exception when invalid_parameter_value then
    if sqlerrm<>'sale_has_active_asaas_charge' then raise; end if;
  end;
  if (select status from public.sales where id=v_sale)<>'active'
    or exists(select 1 from public.installments where sale_id=v_sale and status='cancelled') then
    raise exception 'failed cancellation partially closed the sale';
  end if;
  reset role;
  update public.asaas_operations set state='closed' where id=v_charge;
  set local role authenticated;
  perform public.cancel_sale(v_sale,'Cancelamento simulado QA');
  if (select status from public.sales where id=v_sale)<>'cancelled' then
    raise exception 'confirmed provider closure did not allow cancellation';
  end if;
  reset role;
end;
$$;
