CREATE OR REPLACE FUNCTION private.set_sale_entry_status() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.entry_status := case when new.entry_cents > 0 then 'pending' else 'not_required' end;
  return new;
end;
$$;
