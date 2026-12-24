CREATE OR REPLACE FUNCTION private.manual_payment_snapshot(p_claim public.sale_payment_creations, p_paid_on date, p_received_cents bigint, p_note text) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_kind text;
  v_object uuid;
  v_amount bigint;
  v_max bigint;
  v_due date;
  v_number integer;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then
    raise exception 'invalid manual payment date or note' using errcode='22023';
  end if;
  select * into v_sale from public.sales where id=p_claim.sale_id and status='active' for update;
  if not found then raise exception 'sale unavailable' using errcode='22023'; end if;

  if p_claim.installment_id is not null then
    v_kind:='installment'; v_object:=p_claim.installment_id;
    select i.amount_cents,i.due_on,i.installment_number into v_amount,v_due,v_number from public.installments i
    where i.id=v_object and i.sale_id=v_sale.id and i.status not in ('paid','cancelled') and i.agreement_id is null for update;
  elsif p_claim.agreement_installment_id is not null then
    v_kind:='agreement_installment'; v_object:=p_claim.agreement_installment_id;
    select i.amount_cents,i.due_on,i.number into v_amount,v_due,v_number from public.agreement_installments i
    join public.agreements a on a.id=i.agreement_id and a.sale_id=v_sale.id and a.status='active'
    where i.id=v_object and i.status='open' for update of i,a;
  else
    v_kind:='entry'; v_object:=v_sale.id;
    if v_sale.entry_status='pending' and p_received_cents is null then v_amount:=v_sale.entry_cents; end if;
  end if;
  if v_amount is null or v_amount<=0 then raise exception 'manual payment unavailable' using errcode='22023'; end if;
  v_max:=v_amount+case when v_due is not null then private.late_charges_cents(v_sale.id,v_amount,v_due,p_paid_on) else 0 end;
  if p_received_cents is not null and p_received_cents not between v_amount and v_max then
    raise exception 'manual payment amount out of range' using errcode='22023';
  end if;
  return jsonb_build_object('kind',v_kind,'object_id',v_object,'sale_id',v_sale.id,'application_id',v_sale.application_id,
    'paid_on',p_paid_on,'note',nullif(trim(p_note),''),'received_cents',p_received_cents,'amount_cents',coalesce(p_received_cents,v_max),
    'nominal_cents',v_amount,'due_on',v_due,'installment_number',v_number,'maximum_cents',v_max);
end;
$$;
