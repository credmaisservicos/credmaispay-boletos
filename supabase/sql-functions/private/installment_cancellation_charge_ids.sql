CREATE OR REPLACE FUNCTION private.installment_cancellation_charge_ids(p_item public.installments) RETURNS text[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_charge_ids text[];
begin
  if p_item.agreement_id is not null
    or private.customer_payment_proof_pending(p_item.sale_id)
    or exists(select 1 from public.sale_payoffs p where p.sale_id=p_item.sale_id and p.status='open')
    or exists(select 1 from public.installment_bundles b where b.sale_id=p_item.sale_id and b.status='open' and p_item.id=any(b.installment_ids)) then
    raise exception 'installment has a shared payment' using errcode='22023';
  end if;
  if exists(select 1 from public.asaas_operations o where o.kind='charge' and o.target_reference='installment:'||p_item.id::text
    and o.state in ('creating','created','uncertain') and (o.remote_id is null or o.store_id<>p_item.store_id))
    or (p_item.provider_charge_id is null and (p_item.boleto_url is not null or p_item.pix_copy_paste is not null)) then
    raise exception 'installment charge reconciliation required' using errcode='22023';
  end if;
  select coalesce(array_agg(ids.charge_id order by ids.charge_id),'{}'::text[]) into v_charge_ids
  from (
    select p_item.provider_charge_id as charge_id where p_item.provider_charge_id is not null
    union
    select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o
      where o.kind='charge' and o.store_id=p_item.store_id and o.target_reference='installment:'||p_item.id::text
        and o.remote_id is not null and (o.state in ('creating','created','uncertain')
          or split_part(o.operation_key,':',1)='pix-automatico-'||p_item.id::text)
  ) ids;
  if exists(select 1 from unnest(v_charge_ids) id where id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$') then
    raise exception 'untracked installment charge' using errcode='22023';
  end if;
  return v_charge_ids;
end;
$_$;
