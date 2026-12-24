CREATE OR REPLACE FUNCTION public.store_effective_fees() RETURNS TABLE(commission_rate_bps integer, monthly_fee_cents bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(st.commission_rate_bps, s.commission_rate_bps), coalesce(st.monthly_fee_cents, s.monthly_fee_cents)
  from public.platform_settings s join public.stores st on st.id = (select private.current_store_id()) where s.singleton
$$;
