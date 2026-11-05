-- Manual write-off can no longer record more than what is owed on the payment date:
-- the received amount is between the installment and the installment plus the late charges (fine and interest) for that date.
-- Before, any amount up to 3x the installment was accepted and the whole difference was stored as fine/interest.

CREATE OR REPLACE FUNCTION public.mark_installment_paid(p_installment_id uuid, p_paid_on date, p_note text DEFAULT NULL::text, p_received_cents bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_installment public.installments;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_max bigint;
  v_received bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status in ('paid', 'cancelled') then
    raise exception 'installment already paid or cancelled' using errcode = '22023';
  end if;
  v_max := v_installment.amount_cents + private.late_charges_cents(v_installment.amount_cents, v_installment.due_on, p_paid_on);
  v_received := coalesce(p_received_cents, v_max);
  if v_received < v_installment.amount_cents or v_received > v_max then
    raise exception 'received amount out of range' using errcode = '22023';
  end if;
  perform private.settle_installment(
    v_installment.id, (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', 'installment.paid_manual', (select auth.uid()),
    jsonb_build_object('method', 'manual', 'paid_on', p_paid_on, 'note', nullif(trim(p_note), ''), 'received_cents', v_received)
  );
  update public.installments
  set paid_amount_cents = v_received, late_charges_cents = v_received - v_installment.amount_cents
  where id = v_installment.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.mark_agreement_installment_paid(p_id uuid, p_paid_on date, p_note text DEFAULT NULL::text, p_received_cents bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item public.agreement_installments;
  v_agreement public.agreements;
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_max bigint;
  v_received bigint;
  v_before bigint;
  v_share bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
  if v_item.status <> 'open' then raise exception 'agreement installment not open' using errcode = '22023'; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id for update;
  if v_agreement.status <> 'active' then raise exception 'agreement not active' using errcode = '22023'; end if;
  select * into v_sale from public.sales where id = v_agreement.sale_id;
  v_max := v_item.amount_cents + private.late_charges_cents(v_item.amount_cents, v_item.due_on, p_paid_on);
  v_received := coalesce(p_received_cents, v_max);
  if v_received < v_item.amount_cents or v_received > v_max then
    raise exception 'received amount out of range' using errcode = '22023';
  end if;

  update public.agreement_installments
  set status = 'paid', paid_at = (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', paid_amount_cents = v_received,
      late_charges_cents = v_received - v_item.amount_cents
  where id = v_item.id;
  select coalesce(sum(amount_cents), 0) into v_before from public.agreement_installments where agreement_id = v_agreement.id and number < v_item.number;
  v_share := floor(v_agreement.store_share_cents::numeric * (v_before + v_item.amount_cents) / v_agreement.total_cents)::bigint
    - floor(v_agreement.store_share_cents::numeric * v_before / v_agreement.total_cents)::bigint;
  if v_share > 0 then
    insert into public.store_payouts (store_id, sale_id, agreement_installment_id, source, amount_cents, gross_cents, commission_cents)
    values (v_agreement.store_id, v_agreement.sale_id, v_item.id, 'agreement', v_share, v_item.amount_cents, 0)
    on conflict do nothing;
  end if;
  if not exists (select 1 from public.agreement_installments where agreement_id = v_agreement.id and status = 'open') then
    update public.agreements set status = 'completed' where id = v_agreement.id;
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_agreement.store_id, v_sale.application_id, (select auth.uid()), 'agreement.installment_paid',
    jsonb_build_object('agreement_id', v_agreement.id, 'installment_number', v_item.number, 'received_cents', v_received,
      'payout_cents', v_share, 'paid_on', p_paid_on, 'note', nullif(trim(p_note), '')));
end;
$function$;
