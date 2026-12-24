CREATE OR REPLACE FUNCTION private.bureau_price_items(p_items text[], p_document_type text, p_cep text, p_markup_bps integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_prices jsonb := '{}'::jsonb; v_item public.bureau_items; v_code text;
begin
  if p_items is null or cardinality(p_items) = 0 or cardinality(p_items) > 15
    or cardinality(p_items) <> (select count(distinct x) from unnest(p_items) x) then
    raise exception 'itens_invalidos' using errcode = '22023';
  end if;
  foreach v_code in array p_items loop
    select * into v_item from public.bureau_items where code = v_code and active;
    if not found or not (p_document_type = any (v_item.documents)) then raise exception 'itens_invalidos' using errcode = '22023'; end if;
    if v_item.requires_cep and p_cep is null then raise exception 'cep_obrigatorio' using errcode = '22023'; end if;
    v_prices := v_prices || jsonb_build_object(v_code, jsonb_build_object('provider', v_item.price_cents,
      'store', private.bureau_store_price(v_item.price_cents, p_markup_bps)));
  end loop;
  return v_prices;
end; $$;
