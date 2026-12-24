CREATE OR REPLACE FUNCTION private.agreement_cancellation_charge_ids(p_agreement_id uuid) RETURNS text[]
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_charge_ids text[];
begin
  if exists(
    select 1 from public.agreement_installments ai
    where ai.agreement_id=p_agreement_id and (
      (ai.pix_charge_id is null and (ai.boleto_url is not null or ai.digitable_line is not null or ai.pix_copy_paste is not null))
      or (ai.pix_charge_id is not null and not exists(
        select 1 from public.asaas_operations o
        where o.kind='charge' and o.store_id=ai.store_id and o.target_reference='agreement_installment:'||ai.id::text
          and o.state in ('creating','created','uncertain','closed') and ai.pix_charge_id='asaas:'||o.environment||':'||o.remote_id
      ))
      or exists(
        select 1 from public.asaas_operations o
        where o.kind='charge' and o.store_id=ai.store_id and o.target_reference='agreement_installment:'||ai.id::text
          and o.state in ('creating','created','uncertain') and o.remote_id is null
      )
    )
  ) then
    raise exception 'agreement charge reconciliation required' using errcode='22023';
  end if;

  select coalesce(array_agg(ids.charge_id order by ids.charge_id),'{}'::text[]) into v_charge_ids
  from (
    select ai.pix_charge_id as charge_id from public.agreement_installments ai
    where ai.agreement_id=p_agreement_id and ai.pix_charge_id is not null
    union
    select 'asaas:'||o.environment||':'||o.remote_id
    from public.agreement_installments ai join public.asaas_operations o
      on o.target_reference='agreement_installment:'||ai.id::text and o.store_id=ai.store_id
    where ai.agreement_id=p_agreement_id and o.kind='charge' and o.state in ('creating','created','uncertain')
  ) ids;
  return v_charge_ids;
end;
$$;
