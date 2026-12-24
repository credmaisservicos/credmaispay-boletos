CREATE OR REPLACE FUNCTION private.advance_after_entry() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.entry_status = 'paid' and old.entry_status is distinct from 'paid' then perform private.create_sale_advance(new.id); end if;
  return null;
end $$;
