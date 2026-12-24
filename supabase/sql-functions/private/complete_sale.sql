CREATE OR REPLACE FUNCTION private.complete_sale(p_application_id uuid, p_first_due_on date) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_application public.applications;
  v_decision public.application_decisions;
  v_sale_id uuid;
  v_regular_installment_cents bigint;
  v_cent_remainder bigint;
begin
  if (select private.current_store_id()) is null then
    raise exception 'store access required' using errcode = '42501';
  end if;
  select * into v_application from public.applications
  where id = p_application_id and store_id = (select private.current_store_id())
  for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'approved' then
    raise exception 'application is not approved' using errcode = '22023';
  end if;

  select * into v_decision from public.application_decisions
  where application_id = p_application_id and action = 'approved'
  order by created_at desc limit 1;
  if not found or v_decision.valid_until < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'approval is missing or expired' using errcode = '22023';
  end if;
  if p_first_due_on > (now() at time zone 'America/Sao_Paulo')::date + 90 then
    raise exception 'first due date too far in the future' using errcode = '22023';
  end if;
  if p_first_due_on < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'first due date cannot be in the past' using errcode = '22023';
  end if;

  v_regular_installment_cents := v_decision.approved_total_installments_cents / v_decision.approved_installment_count;
  v_cent_remainder := mod(v_decision.approved_total_installments_cents, v_decision.approved_installment_count);

  insert into public.sales (store_id, application_id, sale_amount_cents, entry_cents, installment_count,
    installment_cents, payment_frequency, addon_rate_bps, total_installments_cents, pricing_version, created_by)
  values (v_application.store_id, p_application_id, v_decision.approved_sale_amount_cents,
    v_decision.approved_entry_cents, v_decision.approved_installment_count,
    v_decision.approved_installment_cents, v_decision.approved_payment_frequency,
    v_decision.approved_addon_rate_bps, v_decision.approved_total_installments_cents,
    v_decision.pricing_version, (select auth.uid()))
  returning id into v_sale_id;

  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents)
  select v_application.store_id, v_sale_id, n,
    case v_decision.approved_payment_frequency
      -- Postgres keeps the anchor day and clamps to the month end (31/01 + 1 month = 28/02).
      when 'monthly' then (p_first_due_on + make_interval(months => n - 1))::date
      when 'weekly' then p_first_due_on + ((n - 1) * 7)
      else p_first_due_on + ((n - 1) * 15)
    end,
    v_regular_installment_cents + case when n <= v_cent_remainder then 1 else 0 end
  from generate_series(1, v_decision.approved_installment_count) as series(n);

  insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on)
  select i.store_id, i.id, channel, i.due_on
  from public.installments i
  cross join (values ('email'), ('whatsapp')) as channels(channel)
  where i.sale_id = v_sale_id;

  update public.applications set status = 'sale_completed', updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'sale.completed',
    jsonb_build_object('payment_frequency', v_decision.approved_payment_frequency, 'pricing_version', v_decision.pricing_version));
  return v_sale_id;
end;
$$;
