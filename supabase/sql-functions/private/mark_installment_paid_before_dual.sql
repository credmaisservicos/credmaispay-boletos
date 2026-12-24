CREATE OR REPLACE FUNCTION private.mark_installment_paid_before_dual(p_installment_id uuid, p_paid_on date, p_note text, p_received_cents bigint, p_reservation_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_installment public.installments; v_sale_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_received bigint; v_max bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator finance access required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation_id,'installment',p_installment_id,p_paid_on,p_received_cents) then
    raise exception 'write-off authorization required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then raise exception 'invalid payment date or note' using errcode='22023'; end if;
  select sale_id into v_sale_id from public.installments where id=p_installment_id;
  if not found then raise exception 'installment not found' using errcode='P0002'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  select * into v_installment from public.installments where id=p_installment_id and sale_id=v_sale_id for update;
  if not found or v_installment.status in ('paid','cancelled') then raise exception 'installment already paid or cancelled' using errcode='22023'; end if;
  if not exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id and installment_id=p_installment_id and reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()) then raise exception 'write-off reservation required' using errcode='22023'; end if;
  v_max:=v_installment.amount_cents+private.late_charges_cents(v_sale_id, v_installment.amount_cents,v_installment.due_on,p_paid_on);
  v_received:=coalesce(p_received_cents,v_max);
  if v_received<v_installment.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  perform private.settle_installment(v_installment.id,(p_paid_on+time '12:00') at time zone 'America/Sao_Paulo','installment.paid_manual',(select auth.uid()),jsonb_build_object('method','manual','paid_on',p_paid_on,'note',nullif(trim(p_note),''),'received_cents',v_received));
  update public.installments set paid_amount_cents=v_received,late_charges_cents=v_received-v_installment.amount_cents where id=v_installment.id;
  update public.installment_bundles set status='replaced',charge_expires_at=now() where sale_id=v_sale_id and status='open' and installment_ids @> array[p_installment_id]::uuid[];
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end; $$;
