CREATE OR REPLACE FUNCTION private.skip_payouts_of_advance_sales() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.source <> 'advance' and exists (select 1 from public.sales s where s.id = new.sale_id and s.payout_model = 'advance') then
    return null;
  end if;
  return new;
end $$;
