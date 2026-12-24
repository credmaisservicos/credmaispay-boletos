CREATE OR REPLACE FUNCTION public.reserve_installment_pix(p_installment_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale_id uuid; v_sale public.sales; v_item public.installments; v_result jsonb; v_claim uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_amount bigint;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select sale_id into v_sale_id from public.installments where id = p_installment_id;
  if not found then return jsonb_build_object('unavailable', true); end if;
  select * into v_sale from public.sales where id = v_sale_id for update;
  if not found then return jsonb_build_object('unavailable', true); end if;
  select * into v_item from public.installments where id = p_installment_id for update;
  if not found or v_item.sale_id is distinct from v_sale.id then
    return jsonb_build_object('unavailable', true);
  end if;

  -- An active payoff covers the whole sale. Reject before reusing an old Pix or
  -- reserving a new provider call, even if the lower-level completion guard changes.
  if exists (select 1 from public.sale_payoffs p
    where p.sale_id = v_sale.id and p.status = 'open' and p.charge_expires_at > now()) then
    return jsonb_build_object('unavailable', true);
  end if;

  -- Check the locked installment before reusing a Pix or reserving another provider call.
  if v_item.boleto_url is not null or v_item.digitable_line is not null then
    return jsonb_build_object('unavailable', true);
  end if;
  v_result := public.complete_installment_pix('installment', p_installment_id);
  if v_result is not null then return v_result; end if;
  delete from public.sale_payment_creations where sale_id = v_sale.id and expires_at <= now();
  if exists (select 1 from public.sale_payment_creations c where c.sale_id = v_sale.id) then
    return jsonb_build_object('busy', true);
  end if;
  if v_sale.status <> 'active' or v_item.status in ('paid','cancelled') or v_item.agreement_id is not null then
    return jsonb_build_object('unavailable', true);
  end if;
  v_amount := v_item.amount_cents + case when v_item.due_on < v_today
    then private.late_charges_cents(v_sale_id, v_item.amount_cents, v_item.due_on, v_today) else 0 end;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
  values(v_sale.id,'installment',v_item.id,now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',v_amount,'previous_charge_id',v_item.provider_charge_id);
end;
$$;
