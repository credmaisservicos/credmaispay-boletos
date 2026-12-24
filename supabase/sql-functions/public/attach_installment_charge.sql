CREATE OR REPLACE FUNCTION public.attach_installment_charge(p_installment_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone, p_amount_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_item public.installments; v_application_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_item from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_item.status in ('paid', 'cancelled') or v_item.agreement_id is not null then raise exception 'installment is not payable' using errcode = '22023'; end if;
  if v_item.boleto_url is not null or v_item.digitable_line is not null or (v_item.provider_charge_id is not null and v_item.pix_copy_paste is null) then
    raise exception 'installment has a boleto charge' using errcode = '22023';
  end if;
  if exists (select 1 from public.sale_payoffs p where p.sale_id = v_item.sale_id and p.status = 'open' and p.charge_expires_at > now()) then
    raise exception 'sale payoff is active' using errcode = '22023';
  end if;
  if exists(select 1 from public.installment_bundles b where b.sale_id=v_item.sale_id and b.status='open'
    and b.charge_expires_at>now() and v_item.id=any(b.installment_ids)) then
    raise exception 'installment bundle is active' using errcode='22023';
  end if;
  if v_item.pix_copy_paste is not null and v_item.pix_expires_at > now() then raise exception 'a pix charge is still active' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' or p_amount_cents < v_item.amount_cents then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.installments set provider_charge_id = p_charge_id, pix_copy_paste = p_copy_paste, pix_expires_at = p_expires_at where id = v_item.id;
  select application_id into v_application_id from public.sales where id = v_item.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_item.store_id, v_application_id, null, 'installment.pix_created',
    jsonb_build_object('installment_id', v_item.id, 'installment_number', v_item.installment_number, 'amount_cents', p_amount_cents, 'expires_at', p_expires_at));
end;
$$;
