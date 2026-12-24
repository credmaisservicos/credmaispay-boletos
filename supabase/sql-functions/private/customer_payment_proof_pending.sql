CREATE OR REPLACE FUNCTION private.customer_payment_proof_pending(p_sale_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists(select 1 from public.sale_payment_creations c
    where c.sale_id = p_sale_id and c.kind = 'payment_proof' and c.expires_at > now())
    or exists(select 1 from public.customer_requests r
      where r.sale_id = p_sale_id and r.kind = 'comprovante' and r.status = 'open');
$$;
