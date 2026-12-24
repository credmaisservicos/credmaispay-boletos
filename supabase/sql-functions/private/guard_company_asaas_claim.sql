CREATE OR REPLACE FUNCTION private.guard_company_asaas_claim() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
begin
  select * into v_sale from public.sales
  where id = private.charge_target_sale(new.target_reference) and buyer_company is not null for update;
  if found and (v_sale.store_id is distinct from new.store_id
    or v_sale.status <> 'active' or not private.company_payment_allowed(v_sale.id)) then
    raise exception 'company payment requires an active sale and accepted contract evidence' using errcode = '22023';
  end if;
  return new;
end;
$$;
