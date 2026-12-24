CREATE OR REPLACE FUNCTION private.check_approved_customer_price() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_app public.applications;
begin
  if new.action<>'approved' then return new; end if;
  select * into v_app from public.applications where id=new.application_id and store_id=new.store_id and proposed_cash_price_cents is not null for share;
  if v_app.proposed_cash_price_cents is not null and (
    new.approved_sale_amount_cents is distinct from v_app.proposed_sale_amount_cents
    or new.approved_entry_cents>=v_app.proposed_cash_price_cents
    or not private.customer_price_contract_supported((select body from public.contract_templates order by version desc limit 1))
  ) then raise exception 'the customer price and commission require a new quote' using errcode='P0C01'; end if;
  return new;
end;
$$;
