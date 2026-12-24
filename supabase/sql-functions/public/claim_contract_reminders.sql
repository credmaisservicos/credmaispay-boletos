CREATE OR REPLACE FUNCTION public.claim_contract_reminders(p_limit integer) RETURNS TABLE(sale_id uuid, name text, phone text, email text, store_name text, protocol text, cpf text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (r.payload->>'sale_id')::uuid,r.payload->>'name',r.payload->>'phone',r.payload->>'email',r.payload->>'store_name',r.payload->>'protocol',c.cpf
  from public.claim_contract_deliveries(p_limit) r join public.sales s on s.id = (r.payload->>'sale_id')::uuid
    join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where public.begin_operational_delivery(r.delivery_id,r.delivery_token);
$$;
