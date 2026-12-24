CREATE OR REPLACE FUNCTION public.complete_installment_pix(p_kind text, p_id uuid, p_charge_id text DEFAULT NULL::text, p_copy_paste text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_amount_cents bigint DEFAULT NULL::bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_item public.installments; v_agreement_item public.agreement_installments; v_sale public.sales; v_sale_id uuid;
  v_store uuid; v_charge text; v_copy text; v_expiry timestamptz; v_amount bigint; v_payable boolean;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_kind = 'installment' then
    select sale_id into v_sale_id from public.installments where id = p_id;
    if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
    select * into v_sale from public.sales where id = v_sale_id for update;
    if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
    select * into v_item from public.installments where id = p_id for update;
    if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
    v_payable := v_item.sale_id = v_sale.id and v_sale.status = 'active'
      and v_item.status not in ('paid','cancelled') and v_item.agreement_id is null
      and v_item.boleto_url is null and v_item.digitable_line is null
      and not (v_item.provider_charge_id is not null and v_item.pix_copy_paste is null)
      and not exists (select 1 from public.sale_payoffs p where p.sale_id = v_sale.id and p.status = 'open' and p.charge_expires_at > now())
      and not exists (select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open'
        and b.charge_expires_at>now() and v_item.id=any(b.installment_ids))
      and not private.customer_payment_proof_pending(v_sale.id);
    v_store := v_item.store_id; v_charge := v_item.provider_charge_id; v_copy := v_item.pix_copy_paste;
    v_expiry := v_item.pix_expires_at; v_amount := v_item.amount_cents;
  elsif p_kind = 'agreement_installment' then
    select a.sale_id into v_sale_id
    from public.agreement_installments ai join public.agreements a on a.id = ai.agreement_id
    where ai.id = p_id;
    if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
    select * into v_sale from public.sales where id = v_sale_id for update;
    if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
    select * into v_agreement_item from public.agreement_installments where id = p_id for update;
    if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
    v_payable := v_sale.status = 'active' and v_agreement_item.status = 'open' and v_agreement_item.boleto_url is null
      and v_agreement_item.digitable_line is null and exists (select 1 from public.agreements a
      where a.id = v_agreement_item.agreement_id and a.status = 'active' and a.sale_id = v_sale.id)
      and not private.customer_payment_proof_pending(v_sale.id);
    v_store := v_agreement_item.store_id; v_charge := v_agreement_item.pix_charge_id; v_copy := v_agreement_item.pix_copy_paste;
    v_expiry := v_agreement_item.pix_expires_at; v_amount := v_agreement_item.amount_cents;
  else raise exception 'invalid kind' using errcode = '22023'; end if;
  if p_charge_id is not null and (length(p_charge_id) not between 1 and 120 or length(coalesce(p_copy_paste,'')) not between 1 and 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' or p_amount_cents is null or p_amount_cents < v_amount) then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  if not v_payable then return jsonb_build_object('unavailable',true); end if;
  if v_copy is not null and v_expiry > now() then
    if p_charge_id is not null and p_charge_id is distinct from v_charge then return jsonb_build_object('unavailable',true); end if;
    select h.amount_cents into v_amount from public.bank_charge_history h where h.charge_id = v_charge;
    return jsonb_build_object('copyPaste',v_copy,'expiresAt',v_expiry,'amountCents',v_amount);
  end if;
  if p_charge_id is null then return null; end if;
  if p_expires_at <= now() then return jsonb_build_object('unavailable',true); end if;
  perform private.remember_bank_charge(p_charge_id,p_kind,p_id,v_store,p_amount_cents,p_expires_at);
  if p_kind = 'installment' then
    perform public.attach_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  else
    perform public.attach_agreement_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  end if;
  return jsonb_build_object('copyPaste',p_copy_paste,'expiresAt',p_expires_at,'amountCents',p_amount_cents);
end $$;
