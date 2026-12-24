CREATE OR REPLACE FUNCTION private.settle_store_fee_batch(p_id uuid, p_charge text, p_amount bigint, p_paid_at timestamp with time zone) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_batch private.store_fee_batches;
  v_items integer;
  v_matched integer;
  v_paid_at timestamptz := coalesce(p_paid_at, now());
begin
  select * into v_batch from private.store_fee_batches where id = p_id for update;
  if not found or v_batch.charge_id is distinct from p_charge then return 'unknown_charge'; end if;
  if v_batch.state = 'closed' then return 'fee_batch_closed'; end if;
  if p_amount <> v_batch.amount_cents then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values (v_batch.root_store_id,null,'payment.amount_mismatch',jsonb_build_object(
      'batch_id',p_id,'charge_id',p_charge,'expected_cents',v_batch.amount_cents,'received_cents',p_amount));
    return 'amount_mismatch_fee_batch';
  end if;
  if v_batch.state = 'paid' then return 'already_paid'; end if;

  perform 1 from public.store_fees f
    join private.store_fee_batch_items i on i.fee_id = f.id where i.batch_id = p_id order by f.id for update of f;
  select count(*), count(*) filter (where f.network_batch_id = p_id and f.status = 'open' and f.amount_cents = i.amount_cents)
    into v_items, v_matched
  from private.store_fee_batch_items i join public.store_fees f on f.id = i.fee_id
  where i.batch_id = p_id;
  if v_items < 2 or v_items <> v_matched then return 'fee_batch_members_changed'; end if;

  update private.store_fee_batches set state = 'paid', paid_at = v_paid_at, pix_copy_paste = null, expires_at = null where id = p_id;
  update public.store_fees
    set network_batch_id = null, status = 'paid', paid_at = v_paid_at, paid_method = 'bank'
    where network_batch_id = p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  select f.store_id,null,'fee.paid',jsonb_build_object(
    'fee_id',f.id,'reference_month',f.reference_month,'method','bank','batch_id',p_id)
  from private.store_fee_batch_items i join public.store_fees f on f.id = i.fee_id where i.batch_id = p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values (v_batch.root_store_id,null,'fee.batch_paid',jsonb_build_object('batch_id',p_id,'amount_cents',p_amount,'fee_count',v_items));
  return 'fee_paid';
end;
$$;
