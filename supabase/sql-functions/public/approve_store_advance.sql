CREATE OR REPLACE FUNCTION public.approve_store_advance(p_payout_id uuid) RETURNS text
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.apply_store_advance_approval(p_payout_id,null);
$$;
