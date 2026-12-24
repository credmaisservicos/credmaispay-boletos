CREATE OR REPLACE FUNCTION public.attach_store_fee_charge(p_fee_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_fee public.store_fees;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found then raise exception 'fee not found' using errcode = 'P0002'; end if;
  if v_fee.status <> 'open' then raise exception 'fee is not open' using errcode = '22023'; end if;
  if v_fee.charge_id is not null and v_fee.charge_expires_at > now() then raise exception 'a charge is still active' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.store_fees set charge_id = p_charge_id, pix_copy_paste = p_copy_paste, charge_expires_at = p_expires_at where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, null, 'fee.charge_created', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month));
end;
$$;
