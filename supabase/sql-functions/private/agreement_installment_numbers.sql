CREATE OR REPLACE FUNCTION private.agreement_installment_numbers(p_sale_id uuid, p_ids uuid[]) RETURNS integer[]
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case when count(*)=cardinality(p_ids) and count(*) between 1 and 48 then array_agg(i.installment_number order by i.installment_number) end
  from public.installments i
  where i.sale_id=p_sale_id and i.id=any(p_ids) and i.status not in ('paid','cancelled') and i.agreement_id is null;
$$;
