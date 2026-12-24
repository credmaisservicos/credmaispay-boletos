CREATE OR REPLACE FUNCTION public.get_store_nfe_margin_default() RETURNS integer
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id());
begin
  if v_store is null or (select auth.uid()) is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  return (select d.margin_bps from private.store_nfe_margin_defaults d where d.store_id=v_store);
end;
$$;
