-- name: StoreInsightPermissions :one
SELECT
  (SELECT private.current_store_id()) AS active_store_id,
  (SELECT private.store_can('clientes_ler')) AS can_read_customers,
  (SELECT private.store_can('vender')) AS can_sell,
  public.store_billing_block((SELECT private.current_store_id())) AS billing_blocked,
  public.store_access_terms_required() AS access_terms_required;

-- name: StoreBenchmarks :one
SELECT public.store_benchmarks() AS data;

-- name: StoreBirthdayCount :one
SELECT COALESCE((
  SELECT total_count
  FROM public.store_customer_list(
    (SELECT private.current_store_id()), '', 'aniversario_hoje', '', NULL::bigint, 1, 1, ''
  )
), 0)::bigint AS count;

-- name: StoreRepurchaseCount :one
SELECT count(*)::bigint AS count
FROM public.store_repurchase_candidates();
