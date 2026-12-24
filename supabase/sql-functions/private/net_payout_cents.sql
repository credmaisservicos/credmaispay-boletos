CREATE OR REPLACE FUNCTION private.net_payout_cents(p_sale_id uuid, p_from bigint, p_to bigint) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (floor((s.sale_amount_cents - s.commission_cents)::numeric * p_to / s.sale_amount_cents)
        - floor((s.sale_amount_cents - s.commission_cents)::numeric * p_from / s.sale_amount_cents))::bigint
  from public.sales s where s.id = p_sale_id;
$$;
