CREATE OR REPLACE FUNCTION private.alert_sensitive_audit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.event_type in ('installment.paid_manual', 'installment.cancelled', 'installment.written_off', 'store.fees_changed',
    'installment.write_off_reversed', 'fee.reopened', 'installment.payment_reversed', 'entry.payment_reversed') then
    perform private.notify_operator_admins(new.store_id, new.application_id, new.actor_id, 'sensitive.action', '/operador/seguranca',
      jsonb_build_object('action', new.event_type) || coalesce(new.details, '{}'::jsonb));
  end if;
  return new;
end $$;
