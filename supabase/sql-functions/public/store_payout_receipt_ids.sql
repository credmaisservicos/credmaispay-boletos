CREATE OR REPLACE FUNCTION public.store_payout_receipt_ids(p_ids uuid[]) RETURNS TABLE(payout_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select r.payout_id from private.store_payout_receipts((select private.current_store_id()),p_ids) r
  where cardinality(p_ids)<=50 and (select private.store_can('repasses_ler'));
$$;
