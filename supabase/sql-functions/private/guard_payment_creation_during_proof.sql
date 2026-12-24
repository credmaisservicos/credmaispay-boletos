CREATE OR REPLACE FUNCTION private.guard_payment_creation_during_proof() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.kind not in ('manual_writeoff', 'payment_proof') then
    perform 1 from public.sales where id = new.sale_id for update;
    if exists(select 1 from public.customer_requests r where r.sale_id = new.sale_id and r.kind = 'comprovante' and r.status = 'open') then
      raise exception 'payment proof is under review' using errcode = '22023';
    end if;
  end if;
  return new;
end; $$;
