CREATE OR REPLACE FUNCTION private.cancel_advance_with_sale() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.store_payouts set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), cancel_reason = 'Venda cancelada'
    where sale_id = new.id and source = 'advance' and status in ('awaiting_approval', 'pending', 'failed')
      and attempts = 0 and provider_transfer_id is null;
  end if;
  return null;
end $$;
