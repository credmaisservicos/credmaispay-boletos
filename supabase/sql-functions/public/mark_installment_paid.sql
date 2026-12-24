CREATE OR REPLACE FUNCTION public.mark_installment_paid(p_installment_id uuid, p_paid_on date, p_note text, p_received_cents bigint, p_reservation_id uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.record_manual_payment('installment',p_installment_id,p_paid_on,p_note,p_received_cents,p_reservation_id);
$$;
