-- Notification center: more events for both panels, a link per notification, and users may only
-- mark their own notifications as read (no other column can change).

alter table public.user_notifications alter column application_id drop not null;
alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type in (
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled'
));
alter table public.user_notifications add column href text check (href is null or href ~ '^/(loja|operador)(/[A-Za-z0-9_./?=&%-]*)?$');
alter table public.user_notifications add column details jsonb not null default '{}'::jsonb;

revoke update on public.user_notifications from authenticated;
grant update (read_at) on public.user_notifications to authenticated;

-- Helpers: notify the active members of a store, or the active operators.
create function private.notify_store(p_store_id uuid, p_event text, p_href text, p_application_id uuid, p_details jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  select m.user_id, p_store_id, p_application_id, p_event, p_href, coalesce(p_details, '{}'::jsonb)
  from public.user_memberships m
  where m.store_id = p_store_id and m.active and m.role in ('store_admin', 'store_staff')
$$;

create function private.notify_operators(p_store_id uuid, p_event text, p_href text, p_application_id uuid, p_details jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  select m.user_id, p_store_id, p_application_id, p_event, p_href, coalesce(p_details, '{}'::jsonb)
  from public.user_memberships m
  where m.role = 'operator' and m.active
$$;
revoke all on function private.notify_store(uuid, text, text, uuid, jsonb) from public;
revoke all on function private.notify_operators(uuid, text, text, uuid, jsonb) from public;

-- Payout created (customer paid) -> store; payout failed -> operators.
create function private.notify_payout()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application uuid;
begin
  select application_id into v_application from public.sales where id = new.sale_id;
  if tg_op = 'INSERT' then
    perform private.notify_store(new.store_id, 'payout.created', '/loja/repasses', v_application,
      jsonb_build_object('amount_cents', new.amount_cents, 'source', new.source));
  elsif new.status = 'failed' and old.status is distinct from 'failed' then
    perform private.notify_operators(new.store_id, 'payout.failed', '/operador/repasses?filtro=falhas', v_application,
      jsonb_build_object('amount_cents', new.amount_cents, 'error', new.last_error_code));
  end if;
  return new;
end;
$$;
create trigger store_payouts_notify after insert or update of status on public.store_payouts
  for each row execute function private.notify_payout();

-- Payment needing review -> operators.
create function private.notify_payment_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.event_type in ('payment.needs_review', 'payment.amount_mismatch') and new.store_id is not null then
    perform private.notify_operators(new.store_id, 'payment.review', '/operador/auditoria?tipo=' || new.event_type, new.application_id,
      jsonb_build_object('expected_cents', new.details -> 'expected_cents', 'received_cents', new.details -> 'received_cents'));
  end if;
  return new;
end;
$$;
create trigger audit_events_notify_review after insert on public.audit_events
  for each row execute function private.notify_payment_review();

-- Agreement created -> store.
create function private.notify_agreement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application uuid;
begin
  select application_id into v_application from public.sales where id = new.sale_id;
  perform private.notify_store(new.store_id, 'agreement.created', '/loja/solicitacoes/' || v_application, v_application,
    jsonb_build_object('agreement_id', new.id));
  return new;
end;
$$;
create trigger agreements_notify after insert on public.agreements
  for each row execute function private.notify_agreement();

-- Store fee generated -> store.
create function private.notify_fee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.notify_store(new.store_id, 'fee.created', '/loja/mensalidade', null,
    jsonb_build_object('kind', new.kind, 'amount_cents', new.amount_cents, 'due_on', new.due_on));
  return new;
end;
$$;
create trigger store_fees_notify after insert on public.store_fees
  for each row execute function private.notify_fee();

-- Sale cancelled -> store.
create function private.notify_sale_cancelled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform private.notify_store(new.store_id, 'sale.cancelled', '/loja/solicitacoes/' || new.application_id, new.application_id, '{}'::jsonb);
  end if;
  return new;
end;
$$;
create trigger sales_notify_cancelled after update of status on public.sales
  for each row execute function private.notify_sale_cancelled();

revoke all on function private.notify_payout() from public;
revoke all on function private.notify_payment_review() from public;
revoke all on function private.notify_agreement() from public;
revoke all on function private.notify_fee() from public;
revoke all on function private.notify_sale_cancelled() from public;
