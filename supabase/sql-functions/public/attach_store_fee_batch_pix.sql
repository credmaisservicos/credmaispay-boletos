CREATE OR REPLACE FUNCTION public.attach_store_fee_batch_pix(p_id uuid, p_charge text, p_copy_paste text, p_expires_at timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_batch private.store_fee_batches;
begin
  select * into v_batch from private.store_fee_batches where id = p_id for update;
  if not found or v_batch.charge_id is distinct from p_charge or p_charge is null
    or v_batch.state not in ('reserved', 'issued', 'paid') then
    raise exception 'charge does not match the grouped payment' using errcode = '22023';
  end if;
  if v_batch.state = 'paid' then return private.store_fee_batch_summary(p_id); end if;
  if length(coalesce(p_copy_paste, '')) not between 1 and 1000
    or p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '3 days 1 minute' then
    raise exception 'invalid grouped payment Pix' using errcode = '22023';
  end if;
  update private.store_fee_batches
    set state = 'issued', pix_copy_paste = p_copy_paste, expires_at = p_expires_at where id = p_id;
  if v_batch.state = 'reserved' then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values (v_batch.root_store_id,null,'fee.batch_issued',jsonb_build_object('batch_id',p_id,'amount_cents',v_batch.amount_cents));
  end if;
  return private.store_fee_batch_summary(p_id);
end;
$$;
