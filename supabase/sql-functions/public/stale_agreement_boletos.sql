CREATE OR REPLACE FUNCTION public.stale_agreement_boletos(p_environment text, p_limit integer DEFAULT 20) RETURNS TABLE(operation_id uuid, remote_id text, result jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select o.id, o.remote_id, o.result from public.asaas_operations o
  join public.agreement_installments i on o.target_reference = 'agreement_installment:' || i.id::text
  join public.agreements a on a.id = i.agreement_id
  join public.sales s on s.id = a.sale_id
  where o.environment = p_environment and o.kind = 'charge' and o.state = 'created' and o.remote_id is not null
    and (i.status in ('paid', 'cancelled') or a.status <> 'active' or s.status = 'cancelled') and coalesce(o.result ->> 'carnet_check', '') = ''
  order by o.updated_at
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;
