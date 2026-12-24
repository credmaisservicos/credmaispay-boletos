CREATE OR REPLACE FUNCTION public.claim_monthly_report(p_scope text, p_month date) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(bool_or(public.begin_operational_delivery(r.delivery_id,r.delivery_token)),false) from public.claim_monthly_delivery(p_scope,p_month) r;
$$;
