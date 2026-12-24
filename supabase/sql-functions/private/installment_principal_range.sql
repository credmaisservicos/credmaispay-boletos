CREATE OR REPLACE FUNCTION private.installment_principal_range(p_installment_id uuid) RETURNS TABLE(before_cents bigint, upto_cents bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with target as (
    select i.sale_id, i.installment_number from public.installments i where i.id=p_installment_id
  ), totals as (
    select s.sale_amount_cents-s.entry_cents as principal,
      sum(coalesce(i.contract_amount_cents,i.amount_cents)) as total,
      sum(coalesce(i.contract_amount_cents,i.amount_cents)) filter (where i.installment_number<=t.installment_number) as upto,
      coalesce(sum(coalesce(i.contract_amount_cents,i.amount_cents)) filter (where i.installment_number<t.installment_number),0) as before
    from target t join public.sales s on s.id=t.sale_id join public.installments i on i.sale_id=t.sale_id
    group by s.sale_amount_cents,s.entry_cents
  )
  select floor(principal::numeric*before/total)::bigint,floor(principal::numeric*upto/total)::bigint from totals;
$$;
