-- Solve ln(1 + CET), whose interval is derived from the cash flows rather than a fixed annual-rate ceiling.
-- Existing contract bodies and accepted signatures are unchanged.
create or replace function private.cet_annual_rate(p_sale_id uuid)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_start date;
  v_financed numeric;
  v_total numeric;
  v_min_days integer;
  v_low numeric := 0;
  v_high numeric;
  v_mid numeric;
  v_pv numeric;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then return null; end if;
  v_start := (v_sale.created_at at time zone 'America/Sao_Paulo')::date;
  v_financed := v_sale.sale_amount_cents - v_sale.entry_cents;
  if v_financed <= 0 then return 0; end if;
  select sum(i.amount_cents), min(greatest(i.due_on - v_start, 1))
    into v_total, v_min_days from public.installments i where i.sale_id = p_sale_id;
  if coalesce(v_total, 0) <= v_financed then return 0; end if;

  -- Discounting all payments at the earliest due date gives an upper bound for the root.
  v_high := ln(v_total / v_financed) * 365 / v_min_days;
  for step in 1..100 loop
    v_mid := (v_low + v_high) / 2;
    select sum(i.amount_cents * exp(-v_mid * greatest(i.due_on - v_start, 1) / 365.0))
      into v_pv from public.installments i where i.sale_id = p_sale_id;
    if v_pv > v_financed then v_low := v_mid; else v_high := v_mid; end if;
  end loop;
  return exp((v_low + v_high) / 2) - 1;
end; $$;
revoke all on function private.cet_annual_rate(uuid) from public;

-- The previous to_char mask replaced rates with more than seven integer digits with '#'.
create or replace function private.rate_text(p_rate numeric)
returns text language sql immutable set search_path = '' as $$
  select replace(round(p_rate * 100, 2)::text, '.', ',') || '%'
$$;
revoke all on function private.rate_text(numeric) from public;
