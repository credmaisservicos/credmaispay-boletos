CREATE OR REPLACE FUNCTION private.agreement_payment_blocked(p_sale_id uuid, p_ids uuid[], p_replace_boleto boolean) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select private.customer_payment_proof_pending(p_sale_id)
    or exists(select 1 from public.sale_payoffs p where p.sale_id=p_sale_id and p.status='open')
    or exists(select 1 from public.installment_bundles b where b.sale_id=p_sale_id and b.status='open' and b.installment_ids && p_ids)
    or exists(select 1 from public.installments i where i.sale_id=p_sale_id and i.id=any(p_ids)
      and private.installment_blocks_consolidated_payment(i,p_replace_boleto));
$$;
