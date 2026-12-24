CREATE OR REPLACE FUNCTION public.stale_installment_boletos(p_environment text, p_limit integer DEFAULT 20) RETURNS TABLE(operation_id uuid, remote_id text, result jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select o.id, o.remote_id, o.result from public.asaas_operations o
  where o.environment = p_environment and o.kind = 'charge' and o.state = 'created' and o.remote_id is not null
    and coalesce(o.result ->> 'carnet_check', '') = ''
    and (
      exists (select 1 from public.installments i where o.target_reference = 'installment:' || i.id::text and i.status in ('paid', 'cancelled'))
      or exists (select 1 from public.sales s where o.target_reference = 'entry:' || s.id::text and (s.status = 'cancelled' or s.entry_status = 'paid'))
      or exists (select 1 from public.sales s where o.target_reference in ('payoff:' || s.id::text, 'bundle:' || s.id::text) and s.status = 'cancelled')
    )
  order by o.updated_at
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;
