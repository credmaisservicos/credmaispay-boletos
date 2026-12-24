CREATE OR REPLACE FUNCTION private.store_advance_snapshot(p_sale_id uuid, p_store public.stores) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select jsonb_build_object('sale_id',p_sale_id,'method',(p_store).payout_method,
    'destination',(p_store).payout_destination,'key_type',(p_store).payout_pix_key_type);
$$;
