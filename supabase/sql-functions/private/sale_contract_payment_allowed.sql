CREATE OR REPLACE FUNCTION private.sale_contract_payment_allowed(p_sale_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_sale_id is not null and (
    exists(select 1 from public.sale_contracts c where c.sale_id=p_sale_id and c.status='accepted')
    or (
      not exists(select 1 from public.sale_contracts c where c.sale_id=p_sale_id)
      and exists(select 1 from public.sales s where s.id=p_sale_id and s.created_at<timestamptz '2026-11-01 00:00:00+00')
    )
  );
$$;
