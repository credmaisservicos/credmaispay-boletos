CREATE OR REPLACE FUNCTION public.store_credit_portfolios(p_store_ids uuid[]) RETURNS TABLE(store_id uuid, limit_cents bigint, open_cents bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.id,s.credit_portfolio_limit_cents,private.open_financed_principal(null,s.id,null)
  from public.stores s
  where (select private.operator_can('credit')) and cardinality(p_store_ids) between 1 and 50
    and s.id=any(p_store_ids) and s.credit_portfolio_limit_cents is not null;
$$;
