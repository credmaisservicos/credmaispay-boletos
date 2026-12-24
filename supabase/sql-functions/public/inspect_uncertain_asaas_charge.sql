CREATE OR REPLACE FUNCTION public.inspect_uncertain_asaas_charge(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('finance')) then
    raise exception 'finance required' using errcode='42501';
  end if;
  return (select jsonb_build_object('id',o.id,'creator',o.creator,'environment',o.environment,
    'external_reference',o.external_reference,'customer_id',o.customer_id,'billing_type',o.billing_type,'amount_cents',o.amount_cents)
    from public.asaas_operations o
    where o.id=p_id and o.kind='charge' and o.state='uncertain' and o.remote_id is null);
end;
$$;
