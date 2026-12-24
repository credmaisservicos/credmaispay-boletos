CREATE OR REPLACE FUNCTION private.propagate_parent_payout_destination() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.stores set payout_method = new.payout_method, payout_destination = new.payout_destination,
    payout_pix_key_type = new.payout_pix_key_type
  where parent_store_id = new.id and (payout_method, payout_destination, payout_pix_key_type)
    is distinct from (new.payout_method, new.payout_destination, new.payout_pix_key_type);
  return new;
end; $$;
