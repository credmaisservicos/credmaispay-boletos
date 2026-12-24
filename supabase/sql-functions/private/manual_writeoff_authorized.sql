CREATE OR REPLACE FUNCTION private.manual_writeoff_authorized(p_reservation_id uuid, p_kind text, p_id uuid, p_paid_on date, p_received_cents bigint) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists(select 1 from public.sale_payment_creations c
    where c.reservation_id=p_reservation_id and c.kind='manual_writeoff' and c.expires_at>now()
      and c.writeoff_authorized_by=(select auth.uid()) and c.writeoff_ready
      and c.writeoff_paid_on=p_paid_on and c.writeoff_received_cents is not distinct from p_received_cents
      and case p_kind
        when 'installment' then c.installment_id=p_id
        when 'agreement_installment' then c.agreement_installment_id=p_id
        when 'entry' then c.sale_id=p_id and c.installment_id is null and c.agreement_installment_id is null
        else false
      end);
$$;
