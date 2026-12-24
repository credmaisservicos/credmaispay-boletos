CREATE OR REPLACE FUNCTION public.cpf_credit_exposure(p_application_id uuid) RETURNS TABLE(limit_cents bigint, open_cents bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select l.limit_cents,private.open_principal_for_cpf(c.cpf,a.id)
  from public.applications a join public.customers c on c.id=a.customer_id
  join public.cpf_credit_limits l on l.cpf=c.cpf
  where a.id=p_application_id and a.buyer_company is null and (select private.operator_can('credit'));
$$;
