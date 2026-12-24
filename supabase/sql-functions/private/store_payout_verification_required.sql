CREATE OR REPLACE FUNCTION private.store_payout_verification_required(p_store_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case when exists(select 1 from public.store_terms_pilot p where p.store_id=p_store_id and p.enabled)
    then not private.store_payout_identity_verified(p_store_id) else false end;
$$;
