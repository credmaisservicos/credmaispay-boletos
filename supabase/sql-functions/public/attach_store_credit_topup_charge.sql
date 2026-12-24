CREATE OR REPLACE FUNCTION public.attach_store_credit_topup_charge(p_topup_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_topup public.store_credit_topups;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_topup from public.store_credit_topups where id = p_topup_id for update;
  if not found then raise exception 'topup not found' using errcode = 'P0002'; end if;
  if v_topup.status <> 'open' or v_topup.charge_id is not null then raise exception 'topup already has a charge' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.store_credit_topups set charge_id = p_charge_id, pix_copy_paste = p_copy_paste, charge_expires_at = p_expires_at where id = v_topup.id;
end; $$;
