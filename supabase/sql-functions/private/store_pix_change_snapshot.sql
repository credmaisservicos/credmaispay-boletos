CREATE OR REPLACE FUNCTION private.store_pix_change_snapshot(p_store public.stores) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select encode(extensions.digest(jsonb_build_array(p_store.parent_store_id,p_store.active,p_store.person_type,
    private.store_pix_holder_document(p_store),p_store.payout_method,p_store.payout_destination,p_store.payout_pix_key_type,
    lower(btrim(p_store.responsible_email)),regexp_replace(p_store.responsible_phone,'[^0-9]','','g'))::text,'sha256'),'hex');
$$;
