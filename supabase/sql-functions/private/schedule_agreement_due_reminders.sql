CREATE OR REPLACE FUNCTION private.schedule_agreement_due_reminders() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.notification_jobs (store_id, agreement_installment_id, channel, scheduled_on, reminder_kind)
  select new.store_id, new.id, channel, new.due_on, 'due'
  from (values ('email'), ('whatsapp')) as channels(channel)
  on conflict do nothing;
  return new;
end;
$$;
