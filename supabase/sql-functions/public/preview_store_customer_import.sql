CREATE OR REPLACE FUNCTION public.preview_store_customer_import(p_rows jsonb, p_basis_confirmed boolean, p_mode text DEFAULT 'fill_missing'::text) RETURNS uuid
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select public.preview_store_customer_import(p_rows,p_basis_confirmed,p_mode,'spreadsheet')
$$;

CREATE OR REPLACE FUNCTION public.preview_store_customer_import(p_rows jsonb, p_basis_confirmed boolean, p_mode text, p_origin text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_can_read boolean;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_importar'))
    or coalesce(public.store_billing_block(v_store),true) then raise exception 'customer import access required' using errcode='42501'; end if;
  if p_basis_confirmed is distinct from true then raise exception 'store declaration required' using errcode='22023'; end if;
  if p_origin is null or p_origin not in ('spreadsheet','json') then raise exception 'invalid origin' using errcode='22023'; end if;
  v_can_read:=private.store_can('clientes_ler');
  return private.stage_store_customer_import(v_store,v_actor,p_rows,p_mode,p_origin,
    v_can_read,private.store_sees_all(),v_can_read and private.store_can('clientes_editar'));
end;
$$;
