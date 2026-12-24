CREATE OR REPLACE FUNCTION public.store_payout_verification_required() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.store_payout_verification_required((select private.current_store_id()));
$$;
