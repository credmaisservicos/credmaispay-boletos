CREATE OR REPLACE FUNCTION private.record_sale_product_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_role text;
begin
  if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
  v_role:=private.product_event_store_role(new.store_id);
  if v_role is not null then perform private.insert_credit_product_event('sale.completed','loja',new.store_id,v_role); end if;
  return null;
end;
$$;
