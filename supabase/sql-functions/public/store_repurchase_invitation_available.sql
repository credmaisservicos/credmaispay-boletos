CREATE OR REPLACE FUNCTION public.store_repurchase_invitation_available(p_customer_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.store_repurchase_invitation(p_customer_id) is not null;
$$;
