CREATE OR REPLACE FUNCTION private.guard_company_boleto_attachment() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_reference text;
  v_charge text;
begin
  if new.boleto_url is null and new.digitable_line is null then return new; end if;
  if tg_table_name = 'installments' then
    select * into v_sale from public.sales where id = new.sale_id;
    v_reference := 'installment:' || new.id;
    v_charge := new.provider_charge_id;
  else
    select s.* into v_sale from public.agreements a join public.sales s on s.id = a.sale_id and s.store_id = a.store_id
    where a.id = new.agreement_id;
    v_reference := 'agreement_installment:' || new.id;
    v_charge := new.pix_charge_id;
  end if;
  if v_sale.buyer_company is null then return new; end if;
  if (select auth.role()) is distinct from 'service_role' or v_sale.store_id is distinct from new.store_id or v_sale.status <> 'active'
    or not exists (
      select 1 from public.asaas_operations o
      where o.store_id = v_sale.store_id and o.target_reference = v_reference
        and o.kind = 'charge' and o.billing_type = 'BOLETO' and o.state = 'created' and o.customer_id is not null
        and 'asaas:' || o.environment || ':' || o.remote_id = v_charge
    ) then
    raise exception 'company boleto requires a verified Asaas charge' using errcode = '22023';
  end if;
  return new;
end;
$$;
