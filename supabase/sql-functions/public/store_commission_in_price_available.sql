CREATE OR REPLACE FUNCTION public.store_commission_in_price_available() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists(select 1 from private.store_commission_price_eligibility e where e.store_id=(select private.current_store_id()))
    and (select private.store_can('propostas_criar'))
    and private.customer_price_contract_supported((select body from public.contract_templates order by version desc limit 1));
$$;
