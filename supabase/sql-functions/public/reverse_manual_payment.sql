CREATE OR REPLACE FUNCTION public.reverse_manual_payment(p_installment_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_installment public.installments;
  v_sale public.sales;
  v_reason text := trim(coalesce(p_reason, ''));
  v_status text;
  v_payouts jsonb;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(v_reason) < 3 or length(v_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status <> 'paid' then raise exception 'installment is not paid' using errcode = '22023'; end if;
  if v_installment.paid_method is distinct from 'manual' then
    raise exception 'only a manual payment can be reversed' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = v_installment.sale_id for update;
  if v_sale.status = 'cancelled' then raise exception 'sale is cancelled' using errcode = '22023'; end if;

  v_payouts := private.cancel_unsent_payouts(v_installment.id, null, v_reason);

  -- Status before the payment, kept in the payment audit event since this migration; older rows fall
  -- back to "issued" when a boleto exists, otherwise "scheduled" (overdue is derived from due_on).
  select e.details->>'previous_status' into v_status
  from public.audit_events e
  where e.application_id = v_sale.application_id and e.event_type = 'installment.paid_manual'
    and e.details->>'installment_id' = v_installment.id::text
  order by e.created_at desc limit 1;
  if v_status is null or v_status not in ('scheduled', 'issued', 'sent', 'overdue', 'failed') then
    v_status := case when v_installment.boleto_url is not null or v_installment.provider_charge_id is not null then 'issued' else 'scheduled' end;
  end if;

  update public.installments
  set status = v_status, paid_at = null, paid_amount_cents = null, late_charges_cents = 0, paid_method = null
  where id = v_installment.id;
  -- Reminders cancelled by the payment come back when still in the future; the daily job adds overdue ones.
  update public.notification_jobs set status = 'scheduled', updated_at = now()
  where installment_id = v_installment.id and status = 'cancelled' and scheduled_on >= v_today;
  update public.payment_receipts set status = 'expired' where installment_id = v_installment.id and status = 'pending';

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_sale.application_id, (select auth.uid()), 'installment.payment_reversed',
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number,
      'amount_cents', v_installment.amount_cents, 'paid_at', v_installment.paid_at,
      'paid_amount_cents', v_installment.paid_amount_cents, 'late_charges_cents', v_installment.late_charges_cents,
      'restored_status', v_status, 'payouts', v_payouts, 'reason', v_reason));
end $$;
