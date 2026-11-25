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
