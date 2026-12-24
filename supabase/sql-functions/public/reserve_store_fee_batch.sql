CREATE OR REPLACE FUNCTION public.reserve_store_fee_batch(p_fee_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_root uuid := (select private.network_root_id());
  v_ids uuid[];
  v_fee public.store_fees;
  v_batch uuid;
  v_other_batch uuid;
  v_count integer := 0;
  v_amount bigint := 0;
  v_already_reserved integer := 0;
begin
  if v_root is null or not (select private.recent_mfa(300)) then
    raise exception 'matrix administrator with recent verification required' using errcode = '42501';
  end if;
  if not private.network_fee_pix_enabled(v_root) then
    raise exception 'grouped payments are not available' using errcode = '42501';
  end if;
  if array_ndims(p_fee_ids) is distinct from 1 or cardinality(p_fee_ids) not between 2 and 50
    or array_position(p_fee_ids, null) is not null then
    raise exception 'invalid fee selection' using errcode = '22023';
  end if;
  select array_agg(distinct fee.id order by fee.id) into v_ids from unnest(p_fee_ids) fee(id);
  if cardinality(v_ids) <> cardinality(p_fee_ids) then
    raise exception 'invalid fee selection' using errcode = '22023';
  end if;

  perform 1 from public.stores s where s.id = v_root and s.active and s.parent_store_id is null for update;
  if not found or v_root is distinct from (select private.network_root_id()) then
    raise exception 'matrix administrator required' using errcode = '42501';
  end if;
  for v_fee in
    select f.* from public.store_fees f
    join private.network_units() u on u.store_id = f.store_id
    where f.id = any(v_ids)
    order by f.id
    for update of f
  loop
    if v_fee.kind <> 'monthly' or v_fee.status <> 'open' or v_fee.amount_cents <= 0
      or v_fee.charge_id is not null or v_fee.charge_requested_at is not null or v_fee.boleto_url is not null
      or exists (
        select 1 from public.asaas_operations op where op.kind = 'charge'
          and op.target_reference = 'fee:' || v_fee.id::text and op.state in ('creating','created','uncertain')
      ) then
      raise exception 'fee unavailable for grouped payment' using errcode = '22023';
    end if;
    v_count := v_count + 1;
    v_amount := v_amount + v_fee.amount_cents;
    if v_fee.network_batch_id is not null then
      v_already_reserved := v_already_reserved + 1;
      if v_other_batch is not null and v_other_batch <> v_fee.network_batch_id then
        raise exception 'fees belong to another grouped payment' using errcode = '55P03';
      end if;
      v_other_batch := v_fee.network_batch_id;
    end if;
  end loop;

  if v_count <> cardinality(v_ids) then
    raise exception 'fee unavailable for grouped payment' using errcode = '22023';
  end if;
  if v_other_batch is not null then
    if v_already_reserved = v_count and exists (
      select 1 from private.store_fee_batches b
      where b.id = v_other_batch and b.root_store_id = v_root and b.state in ('reserved', 'issued')
        and v_ids = (select array_agg(i.fee_id order by i.fee_id)
          from private.store_fee_batch_items i where i.batch_id = b.id)
    ) then
      return private.store_fee_batch_summary(v_other_batch);
    end if;
    raise exception 'fees belong to another grouped payment' using errcode = '55P03';
  end if;

  insert into private.store_fee_batches(root_store_id,created_by,amount_cents)
  values (v_root,(select auth.uid()),v_amount) returning id into v_batch;
  insert into private.store_fee_batch_items(batch_id,fee_id,amount_cents)
  select v_batch,f.id,f.amount_cents from public.store_fees f where f.id = any(v_ids);
  update public.store_fees set network_batch_id = v_batch where id = any(v_ids);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values (v_root,(select auth.uid()),'fee.batch_reserved',jsonb_build_object('batch_id',v_batch,'fee_count',v_count,'amount_cents',v_amount));
  return private.store_fee_batch_summary(v_batch);
end;
$$;
