CREATE OR REPLACE FUNCTION private.require_terms_for_new_application() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_table_name='applications' then
    if new.status in ('draft','cancelled') or (tg_op='UPDATE' and old.status<>'draft') then return new; end if;
  end if;
  if private.store_terms_required(new.store_id) then
    raise exception 'store terms acceptance required' using errcode='55000';
  end if;
  return new;
end;
$$;
