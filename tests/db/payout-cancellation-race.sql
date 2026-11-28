-- Effective function-definition and grant regression for payout/cancellation lock ordering.
do $$
declare
  v_individual text := regexp_replace(lower(pg_get_functiondef('public.claim_store_payouts(integer)'::regprocedure)), '\s+', ' ', 'g');
  v_batch text := regexp_replace(lower(pg_get_functiondef('public.claim_store_payout_batches(integer)'::regprocedure)), '\s+', ' ', 'g');
  v_cancel text := regexp_replace(lower(pg_get_functiondef('public.cancel_sale(uuid,text)'::regprocedure)), '\s+', ' ', 'g');
  v_individual_sale_lock integer;
  v_individual_payout_lock integer;
  v_batch_sale_lock integer;
  v_batch_payout_lock integer;
  v_batch_active_check integer;
  v_batch_processing integer;
begin
  v_individual_sale_lock := position('for update of sa skip locked' in v_individual);
  v_individual_payout_lock := position('for update of p skip locked' in v_individual);
  if v_individual_sale_lock = 0 or v_individual_payout_lock = 0 or v_individual_sale_lock >= v_individual_payout_lock then
    raise exception 'individual payout claim must lock sales before payouts';
  end if;
  if position('exists (select 1 from public.sales sa where sa.id = p.sale_id and private.store_payout_sendable(sa,p))' in v_individual) = 0 then
    raise exception 'individual payout claim must revalidate active sale before processing';
  end if;

  v_batch_sale_lock := position('order by sa.id for update of sa skip locked' in v_batch);
  v_batch_payout_lock := position('for update of p' in v_batch);
  if v_batch_sale_lock = 0 or v_batch_payout_lock = 0 or v_batch_sale_lock >= v_batch_payout_lock then
    raise exception 'batch payout claim must lock sales in ID order before payouts';
  end if;
  v_batch_active_check := position('not private.store_payout_sendable(sa,p)' in substr(v_batch, v_batch_payout_lock));
  v_batch_processing := position('set status = ''processing''' in substr(v_batch, v_batch_payout_lock));
  if v_batch_active_check = 0 or v_batch_processing = 0 or v_batch_active_check >= v_batch_processing then
    raise exception 'batch payout claim must revalidate active sales before processing';
  end if;

  if position('from public.sales where id = p_sale_id for update' in v_cancel) = 0
     or position('v_sale.status <> ''active''' in v_cancel) = 0 then
    raise exception 'sale cancellation must lock and validate the sale';
  end if;

  if not has_function_privilege('service_role', 'public.claim_store_payouts(integer)', 'execute')
     or has_function_privilege('anon', 'public.claim_store_payouts(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.claim_store_payouts(integer)', 'execute')
     or not has_function_privilege('service_role', 'public.claim_store_payout_batches(integer)', 'execute')
     or has_function_privilege('anon', 'public.claim_store_payout_batches(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.claim_store_payout_batches(integer)', 'execute') then
    raise exception 'payout claim grants changed';
  end if;
  if not has_function_privilege('authenticated', 'public.cancel_sale(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.cancel_sale(uuid,text)', 'execute') then
    raise exception 'sale cancellation grants changed';
  end if;
end;
$$;

-- Call both routines so PostgreSQL plans their statements, including the missing-destination update.
-- The SQL test runner rolls back any claims and does not contact the payment provider.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select count(*) from public.claim_store_payout_batches(1);
select count(*) from public.claim_store_payouts(1);
reset role;

select 'QA_PAYOUT_CANCELLATION_RACE_PASS';
