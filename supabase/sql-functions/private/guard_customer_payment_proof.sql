CREATE OR REPLACE FUNCTION private.guard_customer_payment_proof() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.kind = 'comprovante' then
    if new.sale_id is null or (select auth.role()) is distinct from 'service_role' then
      raise exception 'payment proof reservation required' using errcode = '42501';
    end if;
    perform 1 from public.sales where id = new.sale_id for update;
    if not exists(select 1 from public.sale_payment_creations c where c.sale_id = new.sale_id
      and c.kind = 'payment_proof' and c.expires_at > now()) then
      raise exception 'payment proof reservation required' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;
