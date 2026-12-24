CREATE OR REPLACE FUNCTION private.record_contract_link_product_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.credit_product_metrics_enabled(new.store_id) then
    perform private.insert_credit_product_event('contract.link_sent','loja',new.store_id,'system');
  end if;
  return null;
end;
$$;
