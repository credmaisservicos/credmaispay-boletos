CREATE OR REPLACE FUNCTION private.cancel_unsent_payouts(p_installment_id uuid, p_entry_sale_id uuid, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_payout public.store_payouts;
  v_cancelled jsonb := '[]'::jsonb;
begin
  for v_payout in
    select * from public.store_payouts p
    where p.status <> 'cancelled'
      and ((p_installment_id is not null and p.installment_id = p_installment_id)
        or (p_entry_sale_id is not null and p.sale_id = p_entry_sale_id and p.source in ('entry', 'advance')))
    for update
  loop
    -- A payout that was ever claimed by the worker (attempts > 0) or has a transfer id may already be paid.
    if v_payout.status not in ('awaiting_approval', 'pending', 'failed') or v_payout.attempts > 0 or v_payout.provider_transfer_id is not null then
      raise exception 'payout already sent to the bank' using errcode = '22023';
    end if;
    update public.store_payouts
    set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), cancel_reason = p_reason
    where id = v_payout.id;
    v_cancelled := v_cancelled || jsonb_build_object('payout_id', v_payout.id, 'amount_cents', v_payout.amount_cents,
      'commission_cents', v_payout.commission_cents, 'status', v_payout.status, 'source', v_payout.source);
  end loop;
  return v_cancelled;
end $$;
