CREATE OR REPLACE FUNCTION private.installment_tracked_boleto(p_item public.installments) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists(select 1 from public.asaas_operations o
    where o.store_id=(p_item).store_id and o.kind='charge' and o.billing_type='BOLETO'
      and o.target_reference='installment:'||(p_item).id::text and o.state='created'
      and o.remote_id is not null and (p_item).provider_charge_id='asaas:'||o.environment||':'||o.remote_id);
$$;
