-- Credit module parity with the approved preview: saved views per screen and an automatic reminder
-- to the store 7 days before a preapproval expires.

-- Saved filters now belong to a screen: the queue (existing rows) or the list of all requests.
alter table public.operator_saved_filters add column page text not null default 'fila' check (page in ('fila', 'solicitacoes'));
alter table public.operator_saved_filters drop constraint operator_saved_filters_user_id_name_key;
alter table public.operator_saved_filters add constraint operator_saved_filters_user_page_name_key unique (user_id, page, name);

-- Preapprovals remind their store once, 7 days before they expire.
alter table public.cpf_preapprovals add column reminded_at timestamptz;

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information', 'payout.created',
  'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled', 'support.message', 'store.payout_changed',
  'document.flagged', 'collection.promise_broken', 'upload.received', 'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided', 'announcement.new',
  'task.due', 'material.new', 'approval.expiring', 'agreement.proposal_accepted', 'application.transferred', 'board.post',
  'customer.rating', 'lgpd.request', 'lgpd.due', 'sensitive.action', 'customer.unrecognized', 'payout.completed', 'credit.low_balance',
  'fee.block_warning', 'agreement.offer_requested', 'store.signup_submitted', 'preapproval.expiring']));

-- Called by the daily cron (service role). The store is the one where the customer last bought.
create function public.notify_expiring_preapprovals()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with due as (
    update public.cpf_preapprovals p set reminded_at = now()
    where p.revoked_at is null and p.reminded_at is null
      and p.valid_until between (now() at time zone 'America/Sao_Paulo')::date and (now() at time zone 'America/Sao_Paulo')::date + 7
    returning p.cpf, p.amount_cents, p.valid_until
  ), target as (
    select d.*, (select a.store_id from public.applications a join public.customers c on c.id = a.customer_id
                 where c.cpf = d.cpf order by a.created_at desc limit 1) store_id
    from due d
  ), inserted as (
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
    select m.user_id, t.store_id, 'preapproval.expiring', '/loja/recompra',
           jsonb_build_object('amount_cents', t.amount_cents, 'valid_until', t.valid_until)
    from target t join public.user_memberships m on m.store_id = t.store_id and m.active and m.role in ('store_admin', 'store_staff')
    where t.store_id is not null
    returning 1
  ) select count(*) into v_count from inserted;
  return v_count;
end$$;
revoke all on function public.notify_expiring_preapprovals() from public, anon, authenticated;

notify pgrst, 'reload schema';
