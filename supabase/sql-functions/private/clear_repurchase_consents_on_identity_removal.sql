CREATE OR REPLACE FUNCTION private.clear_repurchase_consents_on_identity_removal() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from private.customer_repurchase_consent_events e where e.customer_id=new.id and e.store_id=new.store_id;
  return null;
end $$;
