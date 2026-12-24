CREATE OR REPLACE FUNCTION public.reserve_installment_cancellation(p_installment_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_reservation jsonb; v_item public.installments; v_authorization jsonb; v_automatic_ids text[];
begin
  v_reservation:=private.reserve_installment_cancellation_base(p_installment_id);
  select * into strict v_item from public.installments where id=p_installment_id;
  select jsonb_build_object('environment',a.environment,'id',a.remote_id,'customer',a.customer_id,'due_on',v_item.due_on) into v_authorization
  from public.pix_automatic_authorizations a where a.sale_id=v_item.sale_id and a.store_id=v_item.store_id and a.status in ('created','active');
  -- Keep the known debit ID even if PAYMENT_DELETED already closed the local operation.
  select coalesce(array_agg(distinct 'asaas:'||o.environment||':'||o.remote_id),'{}'::text[]) into v_automatic_ids
  from public.asaas_operations o where o.kind='charge' and o.store_id=v_item.store_id and o.remote_id is not null
    and o.target_reference='installment:'||p_installment_id::text and split_part(o.operation_key,':',1)='pix-automatico-'||p_installment_id::text;
  return v_reservation||jsonb_build_object('authorization',v_authorization,'automatic_charge_ids',v_automatic_ids);
end;
$$;
