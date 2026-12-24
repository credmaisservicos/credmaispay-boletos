CREATE OR REPLACE FUNCTION public.due_uncertain_asaas_charges(p_environment text) RETURNS TABLE(id uuid, creator uuid, environment text, external_reference text, customer_id text, billing_type text, amount_cents bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then return; end if;
  -- Promote orphaned group operations to the same two-lookups reconciliation used for uncertain requests.
  with stale as (
    select o.id from public.asaas_operations o
    where o.environment = p_environment and o.kind = 'charge' and o.target_reference like 'fee!_batch:%' escape '!'
      and o.state = 'creating' and o.remote_id is null and o.updated_at <= now() - interval '2 hours'
    order by o.updated_at,o.id limit 5 for update skip locked
  )
  update public.asaas_operations o set state = 'uncertain'
    from stale where o.id = stale.id;
  return query select o.id,o.creator,o.environment,o.external_reference,o.customer_id,o.billing_type,o.amount_cents
  from public.asaas_operations o
  where (select auth.role())='service_role' and o.environment=p_environment and o.kind='charge'
    and o.state='uncertain' and o.remote_id is null and o.updated_at<=now()-interval '2 hours'
    and (o.result->>'recovery_creator' is distinct from o.creator::text
      or (o.result->>'recovery_first_empty_at')::timestamptz<=now()-interval '30 minutes')
  order by hashtextextended(o.id::text,floor(extract(epoch from now())/600)::bigint)
  limit 5;
end;
$$;
