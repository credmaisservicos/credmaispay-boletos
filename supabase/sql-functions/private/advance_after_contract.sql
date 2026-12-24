CREATE OR REPLACE FUNCTION private.advance_after_contract() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then perform private.create_sale_advance(new.sale_id); end if;
  return null;
end $$;
