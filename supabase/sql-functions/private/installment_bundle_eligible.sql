CREATE OR REPLACE FUNCTION private.installment_bundle_eligible(p_item public.installments, p_today date) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select (p_item).installment_number between 1 and 48 and (p_item).status not in ('paid','cancelled')
    and (p_item).agreement_id is null and (p_item).due_on < p_today
    and not private.installment_blocks_consolidated_payment(p_item,true);
$$;
