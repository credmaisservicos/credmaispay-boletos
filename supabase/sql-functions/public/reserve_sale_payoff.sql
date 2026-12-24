CREATE OR REPLACE FUNCTION public.reserve_sale_payoff(p_sale_id uuid, p_amount_cents bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales; v_claim uuid; v_amount bigint; v_original bigint; v_discount bigint;
  v_items jsonb; v_ids uuid[]; v_existing public.sale_payoffs; v_previous text; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' or exists(select 1 from public.agreements g where g.sale_id=p_sale_id and g.status='active') then
    return jsonb_build_object('unavailable',true);
  end if;
  if exists(select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open') then
    return jsonb_build_object('unavailable',true);
  end if;
  if exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open' and b.charge_expires_at>now()) then
    return jsonb_build_object('unavailable',true);
  end if;
  perform 1 from public.installments where sale_id=v_sale.id order by installment_number for update;
  if exists(
    select 1 from public.installments i where i.sale_id=v_sale.id and i.status not in ('paid','cancelled') and i.agreement_id is null
      and private.installment_blocks_consolidated_payment(i,true)
  ) then return jsonb_build_object('unavailable',true); end if;
  select jsonb_agg(to_jsonb(p) order by p.installment_number),array_agg(p.installment_id order by p.installment_number),
    sum(p.amount_cents+p.late_charges_cents),sum(p.discount_cents)
  into v_items,v_ids,v_original,v_discount from private.sale_payoff_items(v_sale.id,v_today) p;
  if v_items is null then return jsonb_build_object('unavailable',true); end if;
  v_amount := v_original-v_discount;
  if p_amount_cents is distinct from v_amount then return jsonb_build_object('unavailable',true); end if;
  select * into v_existing from public.sale_payoffs where sale_id=v_sale.id and status='open'
    and amount_cents=v_amount and charge_expires_at>now();
  if found and cardinality(private.reserved_installment_boleto_ids(v_sale.id,null))=0 then return jsonb_build_object('copyPaste',v_existing.pix_copy_paste,'expiresAt',v_existing.charge_expires_at,'amountCents',v_amount); end if;
  select charge_id into v_previous from public.sale_payoffs where sale_id=v_sale.id order by created_at desc limit 1;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  insert into public.sale_payment_creations(sale_id,kind,expires_at)
  values(v_sale.id,'payoff',now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',v_amount,'previous_charge_id',v_previous,
    'boleto_charge_ids',private.reserved_installment_boleto_ids(v_sale.id,null));
end;
$$;
