CREATE OR REPLACE FUNCTION private.sale_cancel_blocker(p_sale_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case
    when exists (select 1 from public.sale_deliveries d where d.sale_id = p_sale_id and d.delivered_on is not null) then 'delivered'
    when exists (select 1 from public.store_payouts p where p.sale_id = p_sale_id and p.source = 'advance'
      and (p.status in ('processing', 'completed') or p.provider_transfer_id is not null or p.attempts > 0)) then 'advance_sent'
  end;
$$;
