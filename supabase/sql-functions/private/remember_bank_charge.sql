CREATE OR REPLACE FUNCTION private.remember_bank_charge(p_charge text, p_kind text, p_id uuid, p_store uuid, p_amount bigint, p_expires timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_inserted text;
begin
  if p_charge is null then return; end if;
  insert into public.bank_charge_history(charge_id, target_kind, target_id, store_id, amount_cents, expires_at)
  values(p_charge, p_kind, p_id, p_store, p_amount, p_expires) on conflict (charge_id) do nothing returning charge_id into v_inserted;
  if not exists (select 1 from public.bank_charge_history h where h.charge_id = p_charge
    and h.target_kind = p_kind and h.target_id = p_id and h.store_id = p_store) then
    raise exception 'bank charge belongs to another debt' using errcode = '22023';
  end if;
  if v_inserted is not null then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,null,'bank_charge.remembered',jsonb_build_object('charge_id',p_charge,'target_kind',p_kind,'target_id',p_id,'amount_cents',p_amount,'expires_at',p_expires));
  end if;
end $$;
