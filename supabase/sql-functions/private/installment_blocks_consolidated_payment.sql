CREATE OR REPLACE FUNCTION private.installment_blocks_consolidated_payment(p_item public.installments, p_replace_boleto boolean) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select (
      ((p_item).boleto_url is not null or (p_item).digitable_line is not null
        or ((p_item).provider_charge_id is not null and (p_item).pix_copy_paste is null)
        or ((p_item).pix_copy_paste is not null and (p_item).pix_expires_at>now()))
      and not (p_replace_boleto and private.installment_tracked_boleto(p_item))
    ) or exists(select 1 from public.asaas_operations o
      where o.store_id=(p_item).store_id and o.kind='charge' and o.target_reference='installment:'||(p_item).id::text
        and o.state in ('creating','created','uncertain')
        and not (p_replace_boleto and o.billing_type='BOLETO' and o.state='created'
          and coalesce((p_item).provider_charge_id='asaas:'||o.environment||':'||o.remote_id,false)));
$$;
