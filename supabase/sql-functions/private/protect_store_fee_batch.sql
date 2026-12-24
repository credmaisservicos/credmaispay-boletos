CREATE OR REPLACE FUNCTION private.protect_store_fee_batch() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if old.network_batch_id is null then return new; end if;
  if new.network_batch_id is distinct from old.network_batch_id then
    if new.network_batch_id is not null or not exists (
      select 1 from private.store_fee_batches b where b.id = old.network_batch_id and b.state in ('paid', 'closed')
    ) then
      raise exception 'grouped payment is active' using errcode = '55P03';
    end if;
    return new;
  end if;
  if row(new.status,new.paid_at,new.paid_method,new.amount_cents,new.store_id,new.kind,new.reference_month,new.charge_id,new.charge_requested_at,
         new.charge_expires_at,new.boleto_url,new.digitable_line,new.pix_copy_paste)
    is distinct from row(old.status,old.paid_at,old.paid_method,old.amount_cents,old.store_id,old.kind,old.reference_month,old.charge_id,old.charge_requested_at,
         old.charge_expires_at,old.boleto_url,old.digitable_line,old.pix_copy_paste) then
    raise exception 'grouped payment is active' using errcode = '55P03';
  end if;
  return new;
end;
$$;
