CREATE OR REPLACE FUNCTION private.store_fee_batch_summary(p_batch_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'id', b.id, 'state', b.state, 'amount_cents', b.amount_cents,
    'copy_paste', case when b.state = 'issued' and b.expires_at > now() then b.pix_copy_paste end,
    'expires_at', b.expires_at, 'paid_at', b.paid_at,
    'fee_count', (select count(*) from private.store_fee_batch_items i where i.batch_id = b.id)
  )
  from private.store_fee_batches b where b.id = p_batch_id
$$;
