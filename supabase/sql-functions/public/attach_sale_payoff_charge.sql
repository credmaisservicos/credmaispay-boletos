CREATE OR REPLACE FUNCTION public.attach_sale_payoff_charge(p_sale_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone, p_amount_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_items jsonb; v_ids uuid[]; v_original bigint; v_discount bigint;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status <> 'active' or exists(select 1 from public.agreements g where g.sale_id=v_sale.id and g.status='active') then
    raise exception 'sale is not payable' using errcode = '22023';
  end if;
  if exists(select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open') then
    raise exception 'payment proof is under review' using errcode='22023';
  end if;
  if exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open' and b.charge_expires_at>now()) then
    raise exception 'installment bundle is active' using errcode='22023';
  end if;
  if exists(select 1 from public.sale_payoffs where charge_id=p_charge_id and sale_id=v_sale.id and status='open') then return; end if;
  if p_charge_id is null or length(p_charge_id)>120 or p_copy_paste is null or length(p_copy_paste)>1000
    or p_expires_at is null or p_expires_at>now()+interval '4 days' then raise exception 'invalid charge details' using errcode='22023'; end if;
  perform 1 from public.installments where sale_id=v_sale.id order by installment_number for update;
  if exists(
    select 1 from public.installments i where i.sale_id=v_sale.id and i.status not in ('paid','cancelled') and i.agreement_id is null
      and private.installment_blocks_consolidated_payment(i,false)
  ) then raise exception 'installment payment is active' using errcode='22023'; end if;
  select jsonb_agg(to_jsonb(p) order by p.installment_number),array_agg(p.installment_id order by p.installment_number),
    sum(p.amount_cents+p.late_charges_cents),sum(p.discount_cents)
  into v_items,v_ids,v_original,v_discount from private.sale_payoff_items(v_sale.id,v_today) p;
  if v_items is null then raise exception 'nothing to pay' using errcode='22023'; end if;
  if p_amount_cents is distinct from v_original-v_discount then raise exception 'payoff amount changed' using errcode='22023'; end if;
  update public.sale_payoffs set status='replaced' where sale_id=v_sale.id and status='open';
  insert into public.sale_payoffs(store_id,sale_id,original_cents,discount_cents,amount_cents,installment_ids,items,charge_id,pix_copy_paste,charge_expires_at)
  values(v_sale.store_id,v_sale.id,v_original,v_discount,p_amount_cents,v_ids,v_items,p_charge_id,p_copy_paste,p_expires_at);
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,null,'payoff.pix_created',
    jsonb_build_object('sale_id',v_sale.id,'amount_cents',p_amount_cents,'discount_cents',v_discount,'installments',cardinality(v_ids),'expires_at',p_expires_at));
end;
$$;
