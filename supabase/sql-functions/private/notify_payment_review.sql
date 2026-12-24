CREATE OR REPLACE FUNCTION private.notify_payment_review() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.event_type in ('payment.needs_review', 'payment.amount_mismatch') and new.store_id is not null then
    perform private.notify_operators(new.store_id, 'payment.review', '/operador/auditoria?tipo=' || new.event_type, new.application_id,
      jsonb_build_object('expected_cents', new.details -> 'expected_cents', 'received_cents', new.details -> 'received_cents'));
  end if;
  return new;
end;
$$;
