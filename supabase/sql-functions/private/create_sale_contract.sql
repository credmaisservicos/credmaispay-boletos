CREATE OR REPLACE FUNCTION private.create_sale_contract() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_render record;
begin
  -- Installments are inserted after the sale row in complete_sale; render at the end of the statement.
  select * into v_render from private.render_contract(new.id);
  if v_render.body is not null then
    insert into public.sale_contracts (store_id, sale_id, template_version, body, body_sha256)
    values (new.store_id, new.id, v_render.version, v_render.body, encode(extensions.digest(v_render.body, 'sha256'), 'hex'))
    on conflict (sale_id) do nothing;
  end if;
  return null;
end;
$$;
