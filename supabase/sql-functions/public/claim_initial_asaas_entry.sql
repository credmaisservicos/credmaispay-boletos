CREATE OR REPLACE FUNCTION public.claim_initial_asaas_entry(p_store uuid, p_environment text, p_key text, p_reference text, p_hash text, p_amount bigint, p_external text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale_id uuid := split_part(p_reference, ':', 2)::uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_reference is distinct from 'entry:' || v_sale_id::text then raise exception 'invalid entry reference' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_environment || ':charge:' || p_reference, 0));
  perform 1 from public.sales where id = v_sale_id for update;
  -- The webhook can close a remote charge without taking the sale lock.
  perform 1 from public.asaas_operations where kind = 'charge' and target_reference = p_reference for update;
  if not private.needs_automatic_entry_charge(v_sale_id) then return null; end if;
  return public.claim_asaas_operation(p_store, p_environment, 'charge', p_key, p_reference, p_hash, p_amount, 'PIX', p_external);
end; $$;
