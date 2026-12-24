CREATE OR REPLACE FUNCTION public.sync_bureau_items(p_items jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' and not (select private.operator_can('admin')) then
    raise exception 'admin access required' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 200 then
    raise exception 'invalid catalog' using errcode = '22023';
  end if;
  insert into public.bureau_items (code, name, price_cents, documents, requires_cep, active, updated_at)
  select i.code, left(i.name, 160), i.price_cents, i.documents, i.requires_cep, true, now()
  from jsonb_to_recordset(p_items) as i(code text, name text, price_cents bigint, documents text[], requires_cep boolean)
  on conflict (code) do update set name = excluded.name, price_cents = excluded.price_cents, documents = excluded.documents,
    requires_cep = excluded.requires_cep, active = true, updated_at = now();
  get diagnostics v_count = row_count;
  update public.bureau_items set active = false, updated_at = now()
  where code not in (select i.code from jsonb_to_recordset(p_items) as i(code text)) and active;
  return v_count;
end; $$;
