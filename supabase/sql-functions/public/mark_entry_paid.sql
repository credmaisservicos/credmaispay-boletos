CREATE OR REPLACE FUNCTION public.mark_entry_paid(p_sale_id uuid, p_paid_on date, p_note text, p_reservation_id uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.record_manual_payment('entry',p_sale_id,p_paid_on,p_note,null,p_reservation_id);
$$;
