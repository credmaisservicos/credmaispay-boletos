alter table public.store_fees add column charge_requested_at timestamptz;

-- Reserve before requesting a charge externally. An uncertain request permanently blocks a local
-- amount correction until its bank outcome is reconciled; the same idempotent request may recover.
create function public.reserve_store_fee_charge(p_id uuid, p_expected_amount bigint, p_previous_charge text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_fee public.store_fees;
begin
  if not ((select private.operator_can('finance')) or (select private.store_can('financeiro'))) then raise exception 'finance required' using errcode = '42501'; end if;
  select * into v_fee from public.store_fees where id = p_id
    and ((select private.operator_can('finance')) or store_id = (select private.current_store_id())) for update;
  if not found then raise exception 'fee not found' using errcode = 'P0002'; end if;
  if not ((select private.operator_can('finance')) or (v_fee.store_id = (select private.current_store_id()) and (select private.store_can('financeiro')))) then raise exception 'finance required' using errcode = '42501'; end if;
  if v_fee.status <> 'open' or v_fee.amount_cents is distinct from p_expected_amount
    or v_fee.charge_id is distinct from p_previous_charge
    or (v_fee.charge_id is not null and v_fee.charge_expires_at > now()) then raise exception 'fee changed or charge active' using errcode = '22023'; end if;
  update public.store_fees set charge_requested_at = coalesce(charge_requested_at, now()) where id = p_id;
  if v_fee.charge_requested_at is null then
    insert into public.audit_events(store_id, actor_id, event_type, details)
    values(v_fee.store_id, (select auth.uid()), 'fee.charge_requested', jsonb_build_object('fee_id', p_id, 'amount_cents', v_fee.amount_cents));
  end if;
end $$;
revoke all on function public.reserve_store_fee_charge(uuid,bigint,text) from public, anon;
grant execute on function public.reserve_store_fee_charge(uuid,bigint,text) to authenticated;

-- Corrections preserve the original audit trail; no action here calls a bank or sends a message.

create function public.correct_open_boleto(p_kind text, p_id uuid, p_boleto_url text, p_digitable_line text, p_previous_url text, p_previous_line text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb; v_store uuid; v_app uuid; v_url text; v_line text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 or p_boleto_url is null
    or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048
    or length(coalesce(p_digitable_line, '')) > 120 then raise exception 'invalid correction' using errcode = '22023'; end if;
  if p_kind = 'installment' then
    select to_jsonb(i), i.store_id, s.application_id, i.boleto_url, i.digitable_line into v_before, v_store, v_app, v_url, v_line
    from public.installments i join public.sales s on s.id = i.sale_id and s.store_id = i.store_id
    where i.id = p_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null and s.status = 'active' for update of i, s;
  elsif p_kind = 'agreement' then
    select to_jsonb(i), i.store_id, s.application_id, i.boleto_url, i.digitable_line into v_before, v_store, v_app, v_url, v_line
    from public.agreement_installments i join public.agreements a on a.id = i.agreement_id and a.store_id = i.store_id
      join public.sales s on s.id = a.sale_id and s.store_id = a.store_id
    where i.id = p_id and i.status = 'open' and a.status = 'active' and s.status = 'active' for update of i, a, s;
  elsif p_kind = 'fee' then
    select to_jsonb(f), f.store_id, f.boleto_url, f.digitable_line into v_before, v_store, v_url, v_line
    from public.store_fees f where f.id = p_id and f.status = 'open' for update;
  else raise exception 'invalid kind' using errcode = '22023'; end if;
  if v_before is null or v_url is null or v_url is distinct from p_previous_url or v_line is distinct from nullif(trim(p_previous_line), '')
    or (v_url = p_boleto_url and v_line is not distinct from nullif(trim(p_digitable_line), '')) then raise exception 'record changed or not open' using errcode = '22023'; end if;
  if p_kind = 'installment' then
    update public.installments set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
  elsif p_kind = 'agreement' then
    update public.agreement_installments set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
  else
    update public.store_fees set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
  end if;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_store, v_app, (select auth.uid()), 'boleto.corrected', jsonb_build_object('kind', p_kind, 'id', p_id,
    'previous_url', v_url, 'previous_line', v_line, 'boleto_url', p_boleto_url, 'digitable_line', nullif(trim(p_digitable_line), ''),
    'reason', trim(p_reason), 'bank_cancelled', false));
end $$;

-- A closed review remains readable. Re-review creates another row instead of overwriting history.
alter table public.reconciliation_reviews add column reopened_at timestamptz,
  add column reopened_by uuid references auth.users(id), add column reopen_reason text;
alter table public.reconciliation_reviews add constraint reconciliation_reopen_shape check (
  (reopened_at is null and reopened_by is null and reopen_reason is null)
  or (reopened_at is not null and reopened_by is not null and reopen_reason is not null and length(trim(reopen_reason)) between 3 and 300));
alter table public.reconciliation_reviews drop constraint reconciliation_reviews_unique;
create unique index reconciliation_reviews_active_once on public.reconciliation_reviews(kind, ref) where reopened_at is null;

create function public.reopen_reconciliation_review(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.reconciliation_reviews;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.reconciliation_reviews where id = p_id for update;
  if not found or v_row.reopened_at is not null then raise exception 'review already reopened or missing' using errcode = '22023'; end if;
  update public.reconciliation_reviews set reopened_at = now(), reopened_by = (select auth.uid()), reopen_reason = trim(p_reason) where id = p_id;
  insert into public.audit_events(actor_id, event_type, details)
  values((select auth.uid()), 'reconciliation.reopened', jsonb_build_object('review_id', v_row.id, 'kind', v_row.kind,
    'ref', v_row.ref, 'previous_note', v_row.note, 'previous_reviewed_by', v_row.reviewed_by, 'previous_reviewed_at', v_row.created_at, 'reason', trim(p_reason)));
end $$;

create function public.change_collection_promise(p_id uuid, p_reopen boolean, p_due_on date, p_previous_due_on date, p_previous_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.collection_contacts; v_app uuid; v_sale_status text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if p_reopen is null or p_due_on is null or p_due_on > (now() at time zone 'America/Sao_Paulo')::date + 365
    or p_due_on < (now() at time zone 'America/Sao_Paulo')::date - 365
    or length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'invalid promise' using errcode = '22023'; end if;
  select * into v_row from public.collection_contacts where id = p_id for update;
  if not found or v_row.promised_on is null or v_row.promised_on is distinct from p_previous_due_on
    or v_row.promise_status is distinct from p_previous_status or (p_reopen and v_row.promise_status = 'open')
    or (not p_reopen and v_row.promise_status <> 'open')
    or (not p_reopen and p_due_on = v_row.promised_on) then raise exception 'promise changed or incompatible state' using errcode = '22023'; end if;
  select application_id, status into v_app, v_sale_status from public.sales where id = v_row.sale_id and store_id = v_row.store_id for update;
  if v_sale_status is distinct from 'active' then raise exception 'sale not active' using errcode = '22023'; end if;
  update public.collection_contacts set promised_on = p_due_on, promise_status = 'open', promise_closed_at = null,
    promise_closed_by = null, promise_close_reason = null, broken_notified_at = null where id = p_id;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_row.store_id, v_app, (select auth.uid()), case when p_reopen then 'collection.promise_reopened' else 'collection.promise_changed' end,
    jsonb_build_object('contact_id', p_id, 'previous', to_jsonb(v_row), 'due_on', p_due_on, 'reason', trim(p_reason)));
end $$;

create function public.manage_scheduled_notification(p_id uuid, p_cancel boolean, p_scheduled_on date, p_previous_on date, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_job public.notification_jobs; v_app uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if p_cancel is null or length(trim(coalesce(p_reason, ''))) not between 3 and 300
    or (not p_cancel and (p_scheduled_on is null or p_scheduled_on < (now() at time zone 'America/Sao_Paulo')::date
      or p_scheduled_on > (now() at time zone 'America/Sao_Paulo')::date + 365)) then raise exception 'invalid schedule' using errcode = '22023'; end if;
  select * into v_job from public.notification_jobs where id = p_id for update;
  if not found or v_job.status <> 'scheduled' or v_job.scheduled_on is distinct from p_previous_on
    or (not p_cancel and v_job.scheduled_on = p_scheduled_on) then raise exception 'job changed or already claimed' using errcode = '22023'; end if;
  if v_job.last_error_code = 'delivery_result_unknown' or v_job.sent_at is not null or v_job.provider_message_id is not null then raise exception 'unknown delivery requires provider check' using errcode = '22023'; end if;
  select s.application_id into v_app from public.sales s
  left join public.installments i on i.sale_id = s.id and i.store_id = s.store_id and i.id = v_job.installment_id
  left join public.agreements a on a.sale_id = s.id and a.store_id = s.store_id
  left join public.agreement_installments ai on ai.agreement_id = a.id and ai.store_id = a.store_id and ai.id = v_job.agreement_installment_id
  where s.store_id = v_job.store_id and s.status = 'active'
    and ((i.id is not null and i.status not in ('paid', 'cancelled')) or (ai.id is not null and ai.status = 'open' and a.status = 'active')) limit 1;
  if not p_cancel and v_app is null then raise exception 'debt not open' using errcode = '22023'; end if;
  update public.notification_jobs set status = case when p_cancel then 'cancelled' else 'scheduled' end,
    scheduled_on = case when p_cancel then scheduled_on else p_scheduled_on end, updated_at = now() where id = p_id;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_job.store_id, v_app, (select auth.uid()), case when p_cancel then 'notification.cancelled' else 'notification.rescheduled' end,
    jsonb_build_object('job_id', p_id, 'previous_on', v_job.scheduled_on, 'scheduled_on', p_scheduled_on, 'attempts', v_job.attempts, 'reason', trim(p_reason)));
end $$;

create function public.correct_open_store_fee(p_id uuid, p_amount_cents bigint, p_due_on date, p_previous_amount bigint, p_previous_due_on date, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_fee public.store_fees;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 99999999999 or p_due_on is null
    or p_due_on < (now() at time zone 'America/Sao_Paulo')::date - 365 or p_due_on > (now() at time zone 'America/Sao_Paulo')::date + 730
    or length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'invalid fee' using errcode = '22023'; end if;
  select * into v_fee from public.store_fees where id = p_id for update;
  if not found or v_fee.status <> 'open' or v_fee.amount_cents is distinct from p_previous_amount or v_fee.due_on is distinct from p_previous_due_on
    or (v_fee.amount_cents = p_amount_cents and v_fee.due_on = p_due_on) then raise exception 'fee changed or not open' using errcode = '22023'; end if;
  -- Expiration alone does not prove the bank can no longer settle this charge. Never detach its ID.
  if v_fee.charge_id is not null or v_fee.boleto_url is not null or v_fee.pix_copy_paste is not null or v_fee.charge_requested_at is not null then raise exception 'bank charge requires substitution procedure' using errcode = '22023'; end if;
  update public.store_fees set amount_cents = p_amount_cents, due_on = p_due_on where id = p_id;
  insert into public.audit_events(store_id, actor_id, event_type, details)
  values(v_fee.store_id, (select auth.uid()), 'fee.corrected', jsonb_build_object('fee_id', p_id, 'previous_amount_cents', v_fee.amount_cents,
    'previous_due_on', v_fee.due_on, 'amount_cents', p_amount_cents, 'due_on', p_due_on, 'reason', trim(p_reason)));
end $$;

alter table public.agreement_installments add column paid_method text check (paid_method in ('manual', 'bank')),
  add column payment_version bigint not null default 0 check (payment_version >= 0);
-- Only rows whose manual write-off has a matching audit event are reversible. Unknown origins stay null.
update public.agreement_installments i set paid_method = 'manual', payment_version = 1 where i.status = 'paid' and exists (
  select 1 from public.audit_events e where e.event_type = 'agreement.installment_paid'
    and e.details->>'agreement_id' = i.agreement_id::text and e.details->>'installment_number' = i.number::text
    and e.details->>'paid_on' = (i.paid_at at time zone 'America/Sao_Paulo')::date::text
    and e.details->>'received_cents' = i.paid_amount_cents::text and e.actor_id is not null);
drop index public.store_payouts_agreement_installment_once;
create unique index store_payouts_agreement_installment_once on public.store_payouts(agreement_installment_id)
  where agreement_installment_id is not null and status <> 'cancelled';

create function public.reverse_manual_agreement_payment(p_id uuid, p_paid_at timestamptz, p_version bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_item public.agreement_installments; v_agreement public.agreements; v_sale public.sales; v_payout public.store_payouts;
  v_receipt public.payment_receipts; v_cancelled jsonb := '[]'::jsonb; v_expired_receipts jsonb := '[]'::jsonb;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found or v_item.status <> 'paid' or v_item.paid_at is distinct from p_paid_at or v_item.payment_version is distinct from p_version then raise exception 'payment changed or not paid' using errcode = '22023'; end if;
  if v_item.paid_method is distinct from 'manual' then raise exception 'only a manual payment can be reversed' using errcode = '22023'; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id for update;
  select * into v_sale from public.sales where id = v_agreement.sale_id for update;
  if v_agreement.status not in ('active', 'completed') or v_sale.status <> 'active' then raise exception 'agreement or sale not active' using errcode = '22023'; end if;
  -- A Pix received after a manual mark returns already_paid, leaving paid_method manual. Even an
  -- expired charge can have an unreported settlement; a generic local reversal cannot prove absence.
  if v_item.pix_charge_id is not null or v_item.pix_copy_paste is not null
    or exists (select 1 from public.audit_events e where e.event_type in ('agreement.installment_pix_created', 'agreement.installment_paid')
      and e.details->>'agreement_id' = v_item.agreement_id::text and e.details->>'installment_number' = v_item.number::text
      and (e.event_type = 'agreement.installment_pix_created' or e.details->>'method' = 'bank'))
    or exists (select 1 from public.provider_webhook_events e where e.charge_id = v_item.pix_charge_id) then
    raise exception 'bank payment evidence or issued Pix requires reconciliation' using errcode = '22023';
  end if;
  -- The worker commits its claim before HTTP. Its row lock serializes with us: expire unclaimed
  -- receipts, but refuse an uncertain/in-flight send rather than confirming a reversal then sending.
  for v_receipt in select * from public.payment_receipts where agreement_installment_id = p_id order by id for update loop
    if v_receipt.status = 'sending' or (v_receipt.status = 'failed' and v_receipt.last_error_code = 'delivery_result_unknown') then
      raise exception 'receipt delivery in progress or unknown' using errcode = '22023';
    end if;
    if v_receipt.status = 'pending' then
      update public.payment_receipts set status = 'expired', last_error_code = 'payment_reversed' where id = v_receipt.id;
      v_expired_receipts := v_expired_receipts || to_jsonb(v_receipt.id);
    end if;
  end loop;
  for v_payout in select * from public.store_payouts where agreement_installment_id = p_id and status <> 'cancelled' for update loop
    if v_payout.status not in ('pending', 'failed') or v_payout.attempts > 0 or v_payout.provider_transfer_id is not null then raise exception 'payout already sent to the bank' using errcode = '22023'; end if;
    update public.store_payouts set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), cancel_reason = trim(p_reason) where id = v_payout.id;
    v_cancelled := v_cancelled || to_jsonb(v_payout);
  end loop;
  update public.agreement_installments set status = 'open', paid_at = null, paid_amount_cents = null, paid_method = null, late_charges_cents = 0 where id = p_id;
  update public.agreements set status = 'active' where id = v_agreement.id;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_item.store_id, v_sale.application_id, (select auth.uid()), 'agreement.payment_reversed',
    jsonb_build_object('agreement_id', v_agreement.id, 'installment_id', p_id, 'previous', to_jsonb(v_item), 'cancelled_payouts', v_cancelled,
      'expired_receipt_ids', v_expired_receipts, 'reason', trim(p_reason)));
end $$;

alter table public.field_commissions add column paid_method text check(paid_method in ('manual', 'bank'));
-- Existing payments are manual only when the original mark is attributable to its matching audit.
update public.field_commissions c set paid_method = 'manual' where c.status = 'paid' and exists (
  select 1 from public.security_events e where e.event_type = 'settings.changed' and e.details->>'area' = 'field_commission_paid'
    and e.details->>'agent_id' = c.agent_id::text and e.created_at = c.paid_at and e.actor_id = c.paid_by);

create or replace function public.pay_field_commissions(p_agent_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row public.field_commissions; v_count integer := 0; v_total bigint := 0; v_sale public.sales;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  -- Lock sales first, matching cancellation/reversal, then commissions; recheck after waiting.
  for v_sale in select s.* from public.sales s where exists(select 1 from public.field_commissions c where c.sale_id = s.id and c.agent_id = p_agent_id and c.status = 'pending') order by s.id for update of s loop
    for v_row in select * from public.field_commissions where sale_id = v_sale.id and agent_id = p_agent_id and status = 'pending' order by id for update loop
      if v_sale.status = 'cancelled' then
        update public.field_commissions set status = 'cancelled' where id = v_row.id;
      else
        update public.field_commissions set status = 'paid', paid_method = 'manual', paid_at = now(), paid_by = (select auth.uid()) where id = v_row.id;
        v_count := v_count + 1; v_total := v_total + v_row.amount_cents;
        insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
        values(v_sale.store_id, v_sale.application_id, (select auth.uid()), 'field.commission_marked_paid', jsonb_build_object('commission_id', v_row.id, 'agent_id', v_row.agent_id, 'amount_cents', v_row.amount_cents, 'paid_method', 'manual'));
      end if;
    end loop;
  end loop;
  insert into public.security_events(actor_id, event_type, details)
  values((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'field_commission_paid', 'agent_id', p_agent_id, 'count', v_count, 'total_cents', v_total));
  return jsonb_build_object('count', v_count, 'total_cents', v_total);
end $$;

create function public.reverse_manual_commission_mark(p_id uuid, p_paid_at timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.field_commissions; v_sale public.sales;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select s.* into v_sale from public.sales s join public.field_commissions c on c.sale_id = s.id where c.id = p_id for update of s;
  select * into v_row from public.field_commissions where id = p_id for update;
  if not found or v_row.status <> 'paid' or v_row.paid_at is distinct from p_paid_at then raise exception 'commission changed or not paid' using errcode = '22023'; end if;
  if v_row.paid_method is distinct from 'manual' then raise exception 'only a manual commission mark can be reversed' using errcode = '22023'; end if;
  -- Field commissions have no bank payout integration. This only undoes the operator's local mark.
  update public.field_commissions set status = case when v_sale.status = 'cancelled' then 'cancelled' else 'pending' end,
    paid_at = null, paid_by = null, paid_method = null where id = p_id;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_sale.store_id, v_sale.application_id, (select auth.uid()), 'field.commission_mark_reversed',
    jsonb_build_object('commission_id', p_id, 'previous', to_jsonb(v_row), 'restored_status', case when v_sale.status = 'cancelled' then 'cancelled' else 'pending' end, 'reason', trim(p_reason), 'money_returned', false));
end $$;

create function public.reassign_field_seller(p_id uuid, p_coordinator_id uuid, p_previous_coordinator uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_seller public.field_agents; v_coordinator public.field_agents;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 or p_id = p_coordinator_id then raise exception 'invalid reassignment' using errcode = '22023'; end if;
  -- Same deterministic order for concurrent team changes. Historical commissions are never updated.
  perform 1 from public.field_agents where user_id in (p_id, p_coordinator_id) order by user_id for update;
  select * into v_seller from public.field_agents where user_id = p_id;
  select * into v_coordinator from public.field_agents where user_id = p_coordinator_id;
  if v_seller.user_id is null or v_seller.kind <> 'seller' or v_seller.coordinator_id is distinct from p_previous_coordinator
    or v_seller.coordinator_id = p_coordinator_id or v_coordinator.user_id is null or v_coordinator.kind <> 'coordinator' or not v_coordinator.active then raise exception 'team changed or coordinator invalid' using errcode = '22023'; end if;
  update public.field_agents set coordinator_id = p_coordinator_id, updated_at = now() where user_id = p_id;
  insert into public.audit_events(actor_id, event_type, details)
  values((select auth.uid()), 'field.seller_reassigned', jsonb_build_object('seller_id', p_id, 'previous_coordinator_id', v_seller.coordinator_id, 'coordinator_id', p_coordinator_id, 'reason', trim(p_reason)));
end $$;

revoke all on function public.correct_open_boleto(text,uuid,text,text,text,text,text), public.reopen_reconciliation_review(uuid,text),
  public.change_collection_promise(uuid,boolean,date,date,text,text), public.manage_scheduled_notification(uuid,boolean,date,date,text),
  public.correct_open_store_fee(uuid,bigint,date,bigint,date,text), public.reverse_manual_agreement_payment(uuid,timestamptz,bigint,text),
  public.reverse_manual_commission_mark(uuid,timestamptz,text), public.reassign_field_seller(uuid,uuid,uuid,text) from public, anon;
grant execute on function public.correct_open_boleto(text,uuid,text,text,text,text,text), public.reopen_reconciliation_review(uuid,text),
  public.change_collection_promise(uuid,boolean,date,date,text,text), public.manage_scheduled_notification(uuid,boolean,date,date,text),
  public.correct_open_store_fee(uuid,bigint,date,bigint,date,text), public.reverse_manual_agreement_payment(uuid,timestamptz,bigint,text),
  public.reverse_manual_commission_mark(uuid,timestamptz,text), public.reassign_field_seller(uuid,uuid,uuid,text) to authenticated;

-- Existing manual write-off keeps its validation and amount/rounding rules.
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
  set status = 'paid', paid_method = 'manual', payment_version = payment_version + 1, paid_at = (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', paid_amount_cents = v_received,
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
    jsonb_build_object('installment_id', v_item.id, 'agreement_id', v_agreement.id, 'installment_number', v_item.number, 'received_cents', v_received,
      'payout_cents', v_share, 'paid_on', p_paid_on, 'note', nullif(trim(p_note), '')));
end;
$function$;

-- Keep the current reconciliation sources; only active reviews hide an exception.
create or replace function private.reconciliation_items()
returns table (kind text, ref text, happened_at timestamptz, charge_id text, amount_cents bigint, outcome text, store_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select case when e.outcome = 'unknown_charge' then 'unknown_charge' when e.outcome = 'already_paid' then 'duplicate_payment' else 'payment_problem' end,
    e.id::text, e.received_at, e.charge_id, e.amount_cents, e.outcome,
    coalesce(
      (select i.store_id from public.installments i where i.provider_charge_id = e.charge_id limit 1),
      (select s.store_id from public.sales s where s.entry_charge_id = e.charge_id limit 1),
      (select f.store_id from public.store_fees f where f.charge_id = e.charge_id limit 1),
      (select t.store_id from public.store_credit_topups t where t.charge_id = e.charge_id limit 1),
      (select p.store_id from public.sale_payoffs p where p.charge_id = e.charge_id limit 1),
      (select b.store_id from public.installment_bundles b where b.charge_id = e.charge_id limit 1))
  from public.provider_webhook_events e
  where e.outcome in ('unknown_charge', 'already_paid', 'installment_cancelled', 'amount_below_installment', 'entry_not_pending',
      'amount_below_entry', 'fee_not_open', 'amount_below_fee', 'amount_below_topup', 'amount_below_payoff', 'payoff_installments_changed',
      'amount_below_bundle', 'bundle_installments_changed')
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = e.id::text and r.reopened_at is null)
  union all
  select 'payout_event', p.transfer_id, p.received_at, null, null, case when p.success then 'payout_completed' else coalesce(p.error_code, 'payout_failed') end, null
  from public.pending_payout_events p
  where p.received_at < now() - interval '1 hour'
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payout_event' and r.ref = p.transfer_id and r.reopened_at is null)
  union all
  select 'payout_stuck', p.id::text, p.processing_started_at, null, p.amount_cents, p.last_error_code, p.store_id
  from public.store_payouts p
  where p.status = 'processing' and p.processing_started_at < now() - interval '1 hour'
$$;

-- Unknown deliveries cannot be retried through the old action either.
CREATE OR REPLACE FUNCTION public.retry_notification_job(p_job_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_job public.notification_jobs;
  v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_job from public.notification_jobs where id = p_job_id for update;
  if not found then raise exception 'notification job not found' using errcode = 'P0002'; end if;
  if v_job.status <> 'failed' then raise exception 'only failed jobs can be retried' using errcode = '22023'; end if;
  if v_job.last_error_code = 'delivery_result_unknown' or v_job.sent_at is not null or v_job.provider_message_id is not null then raise exception 'unknown delivery requires provider check' using errcode = '22023'; end if;
  select s.application_id into v_application_id
  from public.installments i join public.sales s on s.id = i.sale_id and s.store_id = i.store_id
  where i.id = v_job.installment_id and i.store_id = v_job.store_id;
  update public.notification_jobs
  set status = 'scheduled', attempts = 0, last_error_code = null, updated_at = now()
  where id = p_job_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_job.store_id, v_application_id, (select auth.uid()), 'notification.retry_requested',
    jsonb_build_object('channel', v_job.channel, 'job_id', v_job.id));
end;
$function$
;


-- First registration cannot bypass correction history.
CREATE OR REPLACE FUNCTION public.register_agreement_boleto(p_id uuid, p_boleto_url text, p_digitable_line text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item public.agreement_installments;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://' or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto' using errcode = '22023';
  end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found or v_item.status <> 'open' then raise exception 'agreement installment not open' using errcode = '22023'; end if;
  if v_item.boleto_url is not null then raise exception 'existing boleto requires audited correction' using errcode = '22023'; end if;
  update public.agreement_installments set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
end;
$function$
;


-- First registration cannot bypass correction history.
CREATE OR REPLACE FUNCTION public.register_store_fee_boleto(p_fee_id uuid, p_boleto_url text, p_digitable_line text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_fee public.store_fees;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048 or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto details' using errcode = '22023';
  end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  if v_fee.boleto_url is not null then raise exception 'existing boleto requires audited correction' using errcode = '22023'; end if;
  update public.store_fees set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.boleto_registered', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month));
end;
$function$
;


-- Legacy profile edits cannot silently restore an old coordinator after a transfer.
create or replace function public.set_field_agent(p_user_id uuid, p_kind text, p_coordinator_id uuid, p_full_name text,
  p_phone text, p_rate_bps integer, p_override_bps integer, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_role text; v_existing public.field_agents;
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  select role into v_role from public.user_memberships where user_id = p_user_id for update;
  if v_role is not null and v_role <> 'field_agent' then raise exception 'user has another panel' using errcode = '22023'; end if;
  select * into v_existing from public.field_agents where user_id = p_user_id for update;
  if found and (v_existing.kind is distinct from p_kind
    or v_existing.coordinator_id is distinct from case when p_kind = 'seller' then p_coordinator_id end) then
    raise exception 'team change requires explicit reassignment action' using errcode = '22023';
  end if;
  if p_kind = 'seller' and not exists (select 1 from public.field_agents where user_id = p_coordinator_id and kind = 'coordinator') then
    raise exception 'coordinator not found' using errcode = '22023';
  end if;
  if p_kind = 'coordinator' and exists (select 1 from public.field_agents where user_id = p_user_id and kind = 'seller')
    or p_kind = 'seller' and exists (select 1 from public.field_agents where coordinator_id = p_user_id) then
    raise exception 'team change not allowed' using errcode = '22023';
  end if;
  insert into public.user_memberships (user_id, role, store_id, active) values (p_user_id, 'field_agent', null, coalesce(p_active, true))
  on conflict (user_id) do update set active = excluded.active;
  insert into public.field_agents (user_id, kind, coordinator_id, full_name, phone, commission_rate_bps, override_rate_bps, active)
  values (p_user_id, p_kind, case when p_kind = 'seller' then p_coordinator_id end, trim(p_full_name), nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), ''),
    p_rate_bps, case when p_kind = 'coordinator' then p_override_bps else 0 end, coalesce(p_active, true))
  on conflict (user_id) do update set full_name = excluded.full_name,
    phone = excluded.phone, commission_rate_bps = excluded.commission_rate_bps, override_rate_bps = excluded.override_rate_bps,
    active = excluded.active, updated_at = now()
  where public.field_agents.kind = excluded.kind
    and public.field_agents.coordinator_id is not distinct from excluded.coordinator_id;
  if not found then raise exception 'team change requires explicit reassignment action' using errcode = '22023'; end if;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'field_agent', 'user_id', p_user_id, 'kind', p_kind,
    'rate_bps', p_rate_bps, 'override_bps', p_override_bps, 'active', p_active));
end; $$;
