CREATE OR REPLACE FUNCTION private.require_verified_store_payout_for_sale() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.store_payout_verification_required(new.store_id) then
    raise exception 'verified payout account required' using errcode='P0D02';
  end if;
  return new;
end;
$$;
