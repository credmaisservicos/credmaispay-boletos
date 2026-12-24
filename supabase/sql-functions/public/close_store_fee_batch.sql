CREATE OR REPLACE FUNCTION public.close_store_fee_batch(p_id uuid, p_confirmed_charge text, p_actor uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_batch private.store_fee_batches;
begin
  select * into v_batch from private.store_fee_batches where id = p_id for update;
  if not found or not exists (
    select 1 from private.store_network_admins n
    join public.user_memberships m on m.store_id = n.store_id and m.user_id = n.user_id and m.active and m.role = 'store_admin'
    join public.stores s on s.id = m.store_id and s.active and s.parent_store_id is null
    where n.store_id = v_batch.root_store_id and n.user_id = p_actor
  ) then
    raise exception 'matrix administrator required' using errcode = '42501';
  end if;
  if v_batch.state = 'closed' then return true; end if;
  if v_batch.state = 'paid' or v_batch.charge_id is distinct from p_confirmed_charge then return false; end if;
  if v_batch.charge_id is null and exists (
    select 1 from public.asaas_operations op where op.target_reference = 'fee_batch:' || p_id::text
      and op.state in ('creating','created','uncertain')
  ) then
    return false;
  end if;
  update private.store_fee_batches set state = 'closed', pix_copy_paste = null, expires_at = null where id = p_id;
  update public.store_fees set network_batch_id = null where network_batch_id = p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values (v_batch.root_store_id,p_actor,'fee.batch_closed',jsonb_build_object('batch_id',p_id,'charge_id',p_confirmed_charge));
  return true;
end;
$$;
