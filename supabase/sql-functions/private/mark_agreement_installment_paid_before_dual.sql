CREATE OR REPLACE FUNCTION private.mark_agreement_installment_paid_before_dual(p_id uuid, p_paid_on date, p_note text DEFAULT NULL::text, p_received_cents bigint DEFAULT NULL::bigint, p_reservation_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_item public.agreement_installments; v_agreement public.agreements; v_sale public.sales; v_sale_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_max bigint; v_received bigint; v_before bigint; v_share bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation_id,'agreement_installment',p_id,p_paid_on,p_received_cents) then
    raise exception 'write-off authorization required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then raise exception 'invalid payment date or note' using errcode='22023'; end if;
  select a.sale_id into v_sale_id from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id where ai.id=p_id;
  if not found then raise exception 'agreement installment not found' using errcode='P0002'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id and agreement_installment_id=p_id and reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()) then raise exception 'write-off reservation required' using errcode='22023'; end if;
  select * into v_item from public.agreement_installments where id=p_id for update;
  if not found or v_item.status<>'open' then raise exception 'agreement installment not open' using errcode='22023'; end if;
  select * into v_agreement from public.agreements where id=v_item.agreement_id for update;
  if not found or v_agreement.status<>'active' or v_agreement.sale_id<>v_sale_id then raise exception 'agreement not active' using errcode='22023'; end if;
  select * into v_sale from public.sales where id=v_sale_id;
  v_max:=v_item.amount_cents+private.late_charges_cents(v_sale_id, v_item.amount_cents,v_item.due_on,p_paid_on);
  v_received:=coalesce(p_received_cents,v_max);
  if v_received<v_item.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  update public.agreement_installments set status='paid',paid_at=(p_paid_on+time '12:00') at time zone 'America/Sao_Paulo',paid_amount_cents=v_received,late_charges_cents=v_received-v_item.amount_cents where id=v_item.id;
  select coalesce(sum(amount_cents),0) into v_before from public.agreement_installments where agreement_id=v_agreement.id and number<v_item.number;
  v_share:=floor(v_agreement.store_share_cents::numeric*(v_before+v_item.amount_cents)/v_agreement.total_cents)::bigint-floor(v_agreement.store_share_cents::numeric*v_before/v_agreement.total_cents)::bigint;
  if v_share>0 then
    insert into public.store_payouts(store_id,sale_id,agreement_installment_id,source,amount_cents,gross_cents,commission_cents)
    values(v_agreement.store_id,v_agreement.sale_id,v_item.id,'agreement',v_share,v_item.amount_cents,0) on conflict do nothing;
  end if;
  if not exists(select 1 from public.agreement_installments where agreement_id=v_agreement.id and status='open') then update public.agreements set status='completed' where id=v_agreement.id; end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_agreement.store_id,v_sale.application_id,(select auth.uid()),'agreement.installment_paid',jsonb_build_object('agreement_id',v_agreement.id,'installment_number',v_item.number,'received_cents',v_received,'payout_cents',v_share,'paid_on',p_paid_on,'note',nullif(trim(p_note),'')));
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end; $$;
