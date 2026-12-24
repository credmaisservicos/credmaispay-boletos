CREATE OR REPLACE FUNCTION private.insert_credit_product_event(p_event text, p_panel text, p_store uuid, p_actor text, p_properties jsonb DEFAULT '{}'::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into private.product_events(event,panel,store_id,actor_role,properties) values(p_event,p_panel,p_store,p_actor,p_properties);
exception when check_violation then
  -- A missing partition or incompatible metric cannot prevent the underlying action.
  return;
end;
$$;
