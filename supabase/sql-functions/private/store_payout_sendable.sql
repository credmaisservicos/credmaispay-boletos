CREATE OR REPLACE FUNCTION private.store_payout_sendable(p_sale public.sales, p_payout public.store_payouts) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case
    when p_payout.source='advance' then
      p_sale.status in ('active','paid')
      and (coalesce(p_sale.entry_cents,0)=0 or p_sale.entry_status='paid')
      and coalesce(p_payout.eligible_at<=now(),true)
    else p_sale.status='active'
  end;
$$;
