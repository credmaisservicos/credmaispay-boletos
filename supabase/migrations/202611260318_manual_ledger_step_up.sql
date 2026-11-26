-- Require finance access and a recent Auth factor for manual ledger entries.

create or replace function public.write_off_installment(p_installment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_installment public.installments; v_application_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status in ('paid', 'cancelled') or v_installment.written_off_at is not null then raise exception 'installment closed or already written off' using errcode = '22023'; end if;
  if v_installment.due_on > v_today - 90 then raise exception 'installment must be 90 days overdue' using errcode = '22023'; end if;
  update public.installments set written_off_at = now(), write_off_reason = trim(p_reason) where id = v_installment.id;
  select application_id into v_application_id from public.sales where id = v_installment.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'installment.written_off',
    jsonb_build_object('reason', trim(p_reason), 'installment_id', v_installment.id, 'installment_number', v_installment.installment_number, 'amount_cents', v_installment.amount_cents));
end $$;

create or replace function public.mark_store_fee_paid(p_fee_id uuid, p_paid_on date, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee public.store_fees;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  update public.store_fees
  set status = 'paid', paid_at = (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', paid_method = 'manual', note = nullif(trim(p_note), '')
  where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.paid_manual', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'paid_on', p_paid_on, 'note', nullif(trim(p_note), '')));
end;
$$;
