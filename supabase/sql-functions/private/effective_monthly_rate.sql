CREATE OR REPLACE FUNCTION private.effective_monthly_rate(p_sale_id uuid) RETURNS numeric
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales; v_start date; v_low numeric := 0; v_high numeric := 2; v_mid numeric; v_pv numeric; v_financed numeric;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then return null; end if;
  v_start := (v_sale.created_at at time zone 'America/Sao_Paulo')::date;
  v_financed := v_sale.sale_amount_cents - v_sale.entry_cents;
  if v_financed <= 0 then return 0; end if;
  if (select coalesce(sum(amount_cents), 0) from public.installments where sale_id = p_sale_id) <= v_financed then return 0; end if;
  for step in 1..80 loop
    v_mid := (v_low + v_high) / 2;
    select sum(i.amount_cents / power(1 + v_mid, greatest(i.due_on - v_start, 1) / 30.0)) into v_pv from public.installments i where i.sale_id = p_sale_id;
    if v_pv > v_financed then v_low := v_mid; else v_high := v_mid; end if;
  end loop;
  return v_mid;
end; $$;
