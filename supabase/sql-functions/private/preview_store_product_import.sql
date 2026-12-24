CREATE OR REPLACE FUNCTION private.preview_store_product_import(p_rows jsonb, p_mode text, p_origin text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid());
begin
  if v_actor is null or v_store is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  if p_origin is null or p_origin not in ('spreadsheet','json','nfe') then raise exception 'invalid origin' using errcode='22023'; end if;
  return private.stage_store_product_import(v_store,v_actor,p_rows,p_mode,p_origin);
end;
$$;
