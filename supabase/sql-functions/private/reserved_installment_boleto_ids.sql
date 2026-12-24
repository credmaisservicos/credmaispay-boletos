CREATE OR REPLACE FUNCTION private.reserved_installment_boleto_ids(p_sale_id uuid, p_numbers integer[]) RETURNS text[]
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(array_agg(i.provider_charge_id order by i.installment_number),array[]::text[])
  from public.installments i
  where i.sale_id=p_sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null
    and (p_numbers is null or i.installment_number=any(p_numbers))
    and private.installment_tracked_boleto(i);
$$;
