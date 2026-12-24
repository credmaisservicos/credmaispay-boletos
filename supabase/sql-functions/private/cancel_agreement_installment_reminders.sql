CREATE OR REPLACE FUNCTION private.cancel_agreement_installment_reminders() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status <> 'open' and old.status = 'open' then
    update public.notification_jobs set status = 'cancelled', updated_at = now()
    where agreement_installment_id = new.id and status = 'scheduled';
  end if;
  return new;
end;
$$;
