CREATE OR REPLACE FUNCTION private.apply_payout_batch_status(p_batch_id uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update public.store_payouts p
  set status = b.status,
      completed_at = case when b.status = 'completed' then coalesce(p.completed_at, now()) else p.completed_at end,
      last_error_code = b.last_error_code
  from public.store_payout_batches b
  where b.id = p_batch_id and p.batch_id = b.id and p.status not in ('completed', 'cancelled');
$$;
