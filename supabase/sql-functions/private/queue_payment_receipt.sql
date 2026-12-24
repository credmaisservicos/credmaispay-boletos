CREATE OR REPLACE FUNCTION private.queue_payment_receipt() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    insert into public.payment_receipts (store_id, installment_id, agreement_installment_id, channel)
    select new.store_id, case when tg_table_name = 'installments' then new.id end, case when tg_table_name = 'agreement_installments' then new.id end, channel
    from unnest(array['email', 'whatsapp']) as channel;
  end if;
  return new;
end; $$;
