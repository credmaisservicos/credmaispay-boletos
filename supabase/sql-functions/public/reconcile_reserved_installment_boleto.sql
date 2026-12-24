CREATE OR REPLACE FUNCTION public.reconcile_reserved_installment_boleto(p_reservation_id uuid, p_charge_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_sale_id uuid;
  v_claim public.sale_payment_creations;
  v_item public.installments;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_charge_id is null or p_charge_id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid boleto reference' using errcode='22023';
  end if;

  select sale_id into v_sale_id from public.sale_payment_creations where reservation_id=p_reservation_id;
  perform 1 from public.sales where id=v_sale_id and status='active' for update;
  if not found then raise exception 'sale unavailable' using errcode='22023'; end if;
  select * into v_claim from public.sale_payment_creations
  where sale_id=v_sale_id and reservation_id=p_reservation_id and kind in ('payoff','bundle','agreement') and expires_at>now()
  for update;
  if not found then raise exception 'payment reservation expired' using errcode='22023'; end if;

  select i.* into v_item from public.installments i
  where i.sale_id=v_sale_id and i.provider_charge_id=p_charge_id
    and i.status not in ('paid','cancelled') and i.agreement_id is null
    and (v_claim.kind='payoff' or i.installment_number=any(v_claim.bundle_numbers))
  for update;
  if not found or not private.installment_tracked_boleto(v_item) then
    raise exception 'boleto does not match reservation' using errcode='22023';
  end if;

  update public.asaas_operations set state='closed',updated_at=now()
  where store_id=v_item.store_id and kind='charge' and target_reference='installment:'||v_item.id::text
    and billing_type='BOLETO' and state='created' and p_charge_id='asaas:'||environment||':'||remote_id;
  if not found then raise exception 'boleto operation changed' using errcode='22023'; end if;

  update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null,boleto_url=null,digitable_line=null
  where id=v_item.id;
end;
$_$;
