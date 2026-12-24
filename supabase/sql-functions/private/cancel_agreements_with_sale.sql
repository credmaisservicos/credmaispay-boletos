CREATE OR REPLACE FUNCTION private.cancel_agreements_with_sale() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.agreement_installments ai set status = 'cancelled'
    from public.agreements a where a.id = ai.agreement_id and a.sale_id = new.id and ai.status = 'open';
    update public.agreements set status = 'cancelled', cancelled_at = now() where sale_id = new.id and status = 'active';
  end if;
  return new;
end;
$$;
