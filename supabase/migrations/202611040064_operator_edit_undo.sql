-- Operator panel: edit and undo actions that keep history.
-- * Internal CPF notes: only the author edits or deletes a note (reading stays open to every operator).
-- * Customer app announcements: edit title, text and dates (admin, same as create/delete).
-- * Store announcements: edit and cancel (any operator, same as create). Cancelled ones disappear for the stores.
-- * Collection promises: mark as kept or cancelled, so the broken-promise alert stops for them.
-- * Agreement proposals: finance withdraws a pending proposal (status 'expired', like a superseded proposal).
-- * Write-off (perda): finance undoes the accounting mark of an unpaid installment.
-- * Store fees: finance reopens a fee that was marked paid manually by mistake (never a bank payment).
-- Every function re-checks the role and writes an audit event with the reason.

-- ---------------------------------------------------------------------------------------------
-- Internal CPF notes: update/delete limited to the author.
drop policy operator_customer_notes_all on public.operator_customer_notes;
create policy operator_customer_notes_read on public.operator_customer_notes for select to authenticated
  using ((select private.is_operator()));
create policy operator_customer_notes_insert on public.operator_customer_notes for insert to authenticated
  with check ((select private.is_operator()) and created_by = (select auth.uid()));
create policy operator_customer_notes_update on public.operator_customer_notes for update to authenticated
  using ((select private.is_operator()) and created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy operator_customer_notes_delete on public.operator_customer_notes for delete to authenticated
  using ((select private.is_operator()) and created_by = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Customer app announcements: edit (admin, the role that creates and removes them).
create function public.update_customer_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamptz, p_visible_until timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.customer_announcements;
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_title, ''))) not between 3 and 120 or length(trim(coalesce(p_body, ''))) not between 3 and 1500
    or p_visible_from is null or (p_visible_until is not null and p_visible_until <= p_visible_from) then
    raise exception 'invalid announcement' using errcode = '22023';
  end if;
  select * into v_row from public.customer_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  update public.customer_announcements
  set title = trim(p_title), body = trim(p_body), visible_from = p_visible_from, visible_until = p_visible_until
  where id = p_id;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'customer_announcement.updated', jsonb_build_object('id', p_id,
    'before', jsonb_build_object('title', v_row.title, 'visible_from', v_row.visible_from, 'visible_until', v_row.visible_until)));
end $$;
revoke all on function public.update_customer_announcement(uuid, text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.update_customer_announcement(uuid, text, text, timestamptz, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Store announcements: edit and cancel. A cancelled announcement stays as history for the operators.
alter table public.store_announcements add column cancelled_at timestamptz, add column cancelled_by uuid references auth.users(id);
drop policy store_announcements_read on public.store_announcements;
create policy store_announcements_read on public.store_announcements for select to authenticated using (
  (select private.is_operator())
  or (cancelled_at is null and visible_from <= now() and private.announcement_targets_store(audience, segment, store_id, (select private.current_store_id())))
);

-- Title and text always; the publication time only while it is still scheduled (not yet notified).
create function public.update_store_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.store_announcements;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_title, ''))) not between 3 and 120 or length(trim(coalesce(p_body, ''))) not between 3 and 4000 then
    raise exception 'invalid announcement' using errcode = '22023';
  end if;
  select * into v_row from public.store_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  if v_row.cancelled_at is not null then raise exception 'announcement cancelled' using errcode = '22023'; end if;
  if p_visible_from is not null and (v_row.notified_at is not null or p_visible_from <= now()) then
    raise exception 'only a scheduled announcement can be rescheduled to the future' using errcode = '22023';
  end if;
  update public.store_announcements
  set title = trim(p_title), body = trim(p_body), visible_from = coalesce(p_visible_from, visible_from)
  where id = p_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), 'announcement.updated', jsonb_build_object('announcement_id', p_id,
    'before', jsonb_build_object('title', v_row.title, 'visible_from', v_row.visible_from)));
end $$;
revoke all on function public.update_store_announcement(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.update_store_announcement(uuid, text, text, timestamptz) to authenticated;

-- Cancelling hides it from the stores; notified_at is filled so the scheduler never sends it.
create function public.cancel_store_announcement(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.store_announcements;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.store_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  if v_row.cancelled_at is not null then raise exception 'announcement already cancelled' using errcode = '22023'; end if;
  update public.store_announcements
  set cancelled_at = now(), cancelled_by = (select auth.uid()), notified_at = coalesce(notified_at, now())
  where id = p_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), 'announcement.cancelled', jsonb_build_object('announcement_id', p_id, 'title', v_row.title,
    'was_scheduled', v_row.notified_at is null, 'reason', trim(p_reason)));
end $$;
revoke all on function public.cancel_store_announcement(uuid, text) from public, anon;
grant execute on function public.cancel_store_announcement(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Collection promises: 'open' keeps the current behavior; kept/cancelled stop the broken-promise alert
-- (broken_notified_at is filled, which notify_broken_promises already skips). The row stays as history.
alter table public.collection_contacts
  add column promise_status text not null default 'open' check (promise_status in ('open', 'kept', 'cancelled')),
  add column promise_closed_at timestamptz,
  add column promise_closed_by uuid references auth.users(id) on delete set null,
  add column promise_close_reason text check (promise_close_reason is null or length(promise_close_reason) <= 300);
alter table public.collection_contacts add constraint collection_contacts_promise_close
  check (promise_status = 'open' or (promised_on is not null and promise_closed_at is not null));

create function public.close_collection_promise(p_contact_id uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.collection_contacts; v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('kept', 'cancelled') or length(coalesce(p_reason, '')) > 300
    or (p_status = 'cancelled' and length(trim(coalesce(p_reason, ''))) < 3) then
    raise exception 'invalid status or reason' using errcode = '22023';
  end if;
  select * into v_row from public.collection_contacts where id = p_contact_id for update;
  if not found then raise exception 'contact not found' using errcode = 'P0002'; end if;
  if v_row.promised_on is null or v_row.promise_status <> 'open' then raise exception 'no open promise' using errcode = '22023'; end if;
  update public.collection_contacts
  set promise_status = p_status, promise_closed_at = now(), promise_closed_by = (select auth.uid()),
      promise_close_reason = nullif(trim(coalesce(p_reason, '')), ''), broken_notified_at = coalesce(broken_notified_at, now())
  where id = v_row.id;
  select application_id into v_application_id from public.sales where id = v_row.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_row.store_id, v_application_id, (select auth.uid()), 'collection.promise_closed',
    jsonb_build_object('contact_id', v_row.id, 'status', p_status, 'promised_on', v_row.promised_on, 'reason', nullif(trim(coalesce(p_reason, '')), '')));
end $$;
revoke all on function public.close_collection_promise(uuid, text, text) from public, anon;
grant execute on function public.close_collection_promise(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Agreement proposal: withdraw a pending proposal. 'expired' is the status already used when a new
-- proposal replaces a pending one; the customer can no longer accept it.
create function public.withdraw_agreement_proposal(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.agreement_proposals; v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.agreement_proposals where id = p_id for update;
  if not found then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if v_row.status <> 'pending' then raise exception 'proposal is not pending' using errcode = '22023'; end if;
  update public.agreement_proposals set status = 'expired' where id = v_row.id;
  select application_id into v_application_id from public.sales where id = v_row.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_row.store_id, v_application_id, (select auth.uid()), 'agreement.proposal_withdrawn',
    jsonb_build_object('proposal_id', v_row.id, 'total_cents', v_row.total_cents, 'reason', trim(p_reason)));
end $$;
revoke all on function public.withdraw_agreement_proposal(uuid, text) from public, anon;
grant execute on function public.withdraw_agreement_proposal(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Undo a write-off. write_off_installment only sets written_off_at/write_off_reason (the status is not
-- changed), so undoing clears those two fields. Paid or cancelled installments are not touched.
create function public.reverse_installment_write_off(p_installment_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_installment public.installments; v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.written_off_at is null or v_installment.status in ('paid', 'cancelled') then
    raise exception 'installment not written off or already closed' using errcode = '22023';
  end if;
  update public.installments set written_off_at = null, write_off_reason = null where id = v_installment.id;
  select application_id into v_application_id from public.sales where id = v_installment.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'installment.write_off_reversed',
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number,
      'amount_cents', v_installment.amount_cents, 'written_off_at', v_installment.written_off_at,
      'write_off_reason', v_installment.write_off_reason, 'reason', trim(p_reason)));
end $$;
revoke all on function public.reverse_installment_write_off(uuid, text) from public, anon;
grant execute on function public.reverse_installment_write_off(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Reopen a store fee marked paid manually by mistake. A bank-confirmed fee (paid_method 'bank') never reopens.
create function public.reopen_store_fee(p_fee_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_fee public.store_fees;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found then raise exception 'fee not found' using errcode = 'P0002'; end if;
  if v_fee.status <> 'paid' or v_fee.paid_method is distinct from 'manual' then
    raise exception 'only a fee paid manually can be reopened' using errcode = '22023';
  end if;
  update public.store_fees set status = 'open', paid_at = null, paid_method = null, note = null where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.reopened', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month,
    'amount_cents', v_fee.amount_cents, 'paid_at', v_fee.paid_at, 'note', v_fee.note, 'reason', trim(p_reason)));
end $$;
revoke all on function public.reopen_store_fee(uuid, text) from public, anon;
grant execute on function public.reopen_store_fee(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admins are alerted about the new reversals too (same list as before plus the two undo events).
create or replace function private.alert_sensitive_audit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_type in ('installment.paid_manual', 'installment.cancelled', 'installment.written_off', 'store.fees_changed',
    'installment.write_off_reversed', 'fee.reopened') then
    perform private.notify_operator_admins(new.store_id, new.application_id, new.actor_id, 'sensitive.action', '/operador/seguranca',
      jsonb_build_object('action', new.event_type) || coalesce(new.details, '{}'::jsonb));
  end if;
  return new;
end $$;
