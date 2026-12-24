CREATE OR REPLACE FUNCTION public.mark_agreement_installment_paid(p_id uuid, p_paid_on date, p_note text DEFAULT NULL::text, p_received_cents bigint DEFAULT NULL::bigint, p_reservation_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.record_manual_payment('agreement_installment', p_id, p_paid_on, p_note, p_received_cents, p_reservation_id);
  update public.agreement_installments
  set paid_method = 'manual', payment_version = payment_version + 1
  where id = p_id and status = 'paid';
end;
$$;
