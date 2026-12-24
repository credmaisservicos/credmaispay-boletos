CREATE OR REPLACE FUNCTION public.verify_installment_cancellation(p_reservation_id uuid, p_charge_ids text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  update public.sale_payment_creations set installment_cancel_verified=true
  where reservation_id=p_reservation_id and kind='installment_cancel' and expires_at>now()
    and installment_cancel_charge_ids=p_charge_ids;
  if not found then raise exception 'installment cancellation reservation changed' using errcode='22023'; end if;
end;
$$;
