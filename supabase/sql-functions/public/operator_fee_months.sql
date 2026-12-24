CREATE OR REPLACE FUNCTION public.operator_fee_months(p_from date, p_to date) RETURNS TABLE(month date, invoice_count bigint, paid_count bigint, paid_cents bigint)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select f.reference_month, count(*) filter (where f.status <> 'cancelled'), count(*) filter (where f.status = 'paid'),
    coalesce(sum(f.amount_cents) filter (where f.status = 'paid'), 0)::bigint
  from public.store_fees f where f.reference_month between p_from and p_to
  group by f.reference_month order by f.reference_month;
end
$$;
