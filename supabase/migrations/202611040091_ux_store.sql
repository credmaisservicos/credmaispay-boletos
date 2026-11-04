-- Store and analysis UX wave: AI pre-check of each document at the counter, live analysis time, sale
-- cancellation preview, links of the sale sent by WhatsApp, bureau bundles and the low-balance alert.
-- Nothing here decides credit: the pre-check is advisory and never blocks a submission.

-- 1. AI pre-check per document (legible? matches the form?). Written by the server with the service role
--    after the store session is checked; read by the store (same visibility as the document) and operators.
create table public.document_ai_prechecks (
  document_id uuid primary key references public.application_documents(id) on delete cascade,
  store_id uuid not null references public.stores(id),
  application_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'ok', 'attention', 'unavailable')),
  legible boolean,
  matches_form boolean,
  summary text check (summary is null or length(summary) <= 400),
  findings jsonb not null default '[]'::jsonb check (jsonb_typeof(findings) = 'array'),
  model text check (model is null or length(model) <= 60),
  requested_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint document_ai_prechecks_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);
create index document_ai_prechecks_store_idx on public.document_ai_prechecks (store_id, created_at desc);
create index document_ai_prechecks_application_idx on public.document_ai_prechecks (application_id);
alter table public.document_ai_prechecks enable row level security;
revoke all on public.document_ai_prechecks from anon, authenticated;
grant select on public.document_ai_prechecks to authenticated;
-- The store sees a pre-check only when it can see the document itself (staff limited to own applications).
create policy document_ai_prechecks_read on public.document_ai_prechecks for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id())
    and exists (select 1 from public.application_documents d where d.id = document_ai_prechecks.document_id))
);

-- Reserves one pre-check for the caller's store: 'claimed' (the server may call the AI now), 'done',
-- 'busy' (another request is running), 'rate_limited' or 'not_allowed'. A failed check ('unavailable')
-- or a request stuck for 3 minutes can be claimed again. Limits: 40 per hour and 300 per day per store.
create function public.claim_document_precheck(p_document_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_store uuid := (select private.current_store_id());
  v_document public.application_documents;
  v_status text;
  v_existing public.document_ai_prechecks;
begin
  if v_store is null or not (select private.store_can('vender')) then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_document from public.application_documents where id = p_document_id and store_id = v_store and active;
  if not found then return 'not_allowed'; end if;
  select a.status into v_status from public.applications a where a.id = v_document.application_id;
  if v_status not in ('draft', 'submitted', 'in_review', 'needs_information') then return 'not_allowed'; end if;

  select * into v_existing from public.document_ai_prechecks where document_id = p_document_id for update;
  if found and v_existing.status in ('ok', 'attention') then return 'done'; end if;
  if found and v_existing.status = 'pending' and v_existing.created_at > now() - interval '3 minutes' then return 'busy'; end if;
  if (select count(*) from public.document_ai_prechecks c where c.store_id = v_store and c.created_at > now() - interval '1 hour') >= 40
    or (select count(*) from public.document_ai_prechecks c where c.store_id = v_store and c.created_at > now() - interval '1 day') >= 300 then
    return 'rate_limited';
  end if;

  insert into public.document_ai_prechecks (document_id, store_id, application_id, requested_by)
  values (p_document_id, v_store, v_document.application_id, (select auth.uid()))
  on conflict (document_id) do update
    set status = 'pending', legible = null, matches_form = null, summary = null, findings = '[]'::jsonb, model = null,
        requested_by = excluded.requested_by, created_at = now(), finished_at = null;
  return 'claimed';
end;
$$;
revoke all on function public.claim_document_precheck(uuid) from public, anon;
grant execute on function public.claim_document_precheck(uuid) to authenticated;

-- 2. "Tempo médio de análise agora": median minutes from sending to the analysis answer, over the
--    decisions of the last 3 hours (at least 3), else today (Brazil time). Aggregate of the whole queue,
--    no row of another store is returned. Stores and operators only.
create function public.analysis_time_now()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with waits as (
    select d.created_at, extract(epoch from (d.created_at - a.submitted_at)) / 60 as minutes
    from public.application_decisions d
    join public.applications a on a.id = d.application_id
    where d.created_at >= least(now() - interval '3 hours', ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo')
      and a.submitted_at is not null and d.created_at >= a.submitted_at
      and d.created_at - a.submitted_at < interval '24 hours'
  ),
  recent as (select count(*) as n, percentile_cont(0.5) within group (order by minutes) as median from waits where created_at >= now() - interval '3 hours'),
  today as (select count(*) as n, percentile_cont(0.5) within group (order by minutes) as median from waits
            where created_at >= ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo')
  select case
    when not ((select private.current_store_id()) is not null or (select private.is_operator())) then null
    when r.n >= 3 then jsonb_build_object('minutes', round(r.median)::integer, 'sample', r.n, 'window', 'recent')
    when t.n >= 1 then jsonb_build_object('minutes', round(t.median)::integer, 'sample', t.n, 'window', 'today')
    else jsonb_build_object('minutes', null, 'sample', 0, 'window', 'none')
  end
  from recent r, today t;
$$;
revoke all on function public.analysis_time_now() from public, anon;
grant execute on function public.analysis_time_now() to authenticated;

-- 3. Preview of what cancelling a sale does (counts and amounts computed here). Store of the sale or operator.
create function public.sale_cancellation_preview(p_sale_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'status', s.status,
    'open_installments', (select count(*) from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')),
    'open_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')),
    'paid_installments', (select count(*) from public.installments i where i.sale_id = s.id and i.status = 'paid'),
    'scheduled_reminders', (select count(*) from public.notification_jobs j join public.installments i on i.id = j.installment_id
      where i.sale_id = s.id and j.status = 'scheduled' and i.status not in ('paid', 'cancelled')),
    'pending_payouts', (select count(*) from public.store_payouts p where p.sale_id = s.id and p.status in ('pending', 'processing', 'failed')),
    'pending_payouts_cents', (select coalesce(sum(p.amount_cents), 0) from public.store_payouts p where p.sale_id = s.id and p.status in ('pending', 'processing', 'failed')),
    'entry_status', s.entry_status,
    'entry_cents', s.entry_cents)
  from public.sales s
  where s.id = p_sale_id
    and ((select private.is_operator()) or s.store_id = (select private.current_store_id()));
$$;
revoke all on function public.sale_cancellation_preview(uuid) from public, anon;
grant execute on function public.sale_cancellation_preview(uuid) to authenticated;

-- 4. Contract link and entry Pix sent to the customer's WhatsApp from the sale screen: audited, and at most
--    3 sends per sale every 10 minutes (the message goes from the CredMaisPay number).
create function public.record_sale_links_sent(p_sale_id uuid, p_channels text[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_sale public.sales;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found or v_sale.store_id is distinct from (select private.current_store_id()) or not (select private.store_can('vender')) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if v_sale.status <> 'active' then raise exception 'sale is not active' using errcode = '22023'; end if;
  if (select count(*) from public.audit_events e where e.application_id = v_sale.application_id and e.event_type = 'sale.links_sent'
      and e.created_at > now() - interval '10 minutes') >= 3 then
    raise exception 'limite_envio' using errcode = 'P0001';
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'sale.links_sent',
    jsonb_build_object('sale_id', v_sale.id, 'channels', coalesce(to_jsonb(p_channels), '[]'::jsonb)));
end;
$$;
revoke all on function public.record_sale_links_sent(uuid, text[]) from public, anon;
grant execute on function public.record_sale_links_sent(uuid, text[]) to authenticated;

-- 5. Bureau bundles offered to the store ("Análise rápida" and "Completa"), set by an admin.
alter table public.platform_settings
  add column bureau_quick_items text[] not null default '{cpf_receita,credcadastral}' check (cardinality(bureau_quick_items) <= 15),
  add column bureau_full_items text[] not null default '{cpf_receita,credcadastral,serasa_premium,cenprot}' check (cardinality(bureau_full_items) <= 15);
grant select (bureau_quick_items, bureau_full_items) on public.platform_settings to authenticated;

create function public.set_bureau_bundles(p_quick text[], p_full text[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_quick is null or p_full is null or cardinality(p_quick) > 15 or cardinality(p_full) > 15
    or exists (select 1 from unnest(p_quick || p_full) x where not exists (select 1 from public.bureau_items i where i.code = x)) then
    raise exception 'invalid bureau bundles' using errcode = '22023';
  end if;
  update public.platform_settings
  set bureau_quick_items = p_quick, bureau_full_items = p_full, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;
revoke all on function public.set_bureau_bundles(text[], text[]) from public, anon;
grant execute on function public.set_bureau_bundles(text[], text[]) to authenticated;

-- 6. Low-balance alert: threshold per store (default R$ 30,00). Crossing below it on a debit notifies the store.
alter table public.store_credit_balances
  add column low_balance_cents bigint not null default 3000 check (low_balance_cents between 0 and 1000000);

create function public.set_store_credit_alert(p_cents bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not ((select private.store_can('financeiro')) or (select private.store_can('vender'))) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if p_cents is null or p_cents not between 0 and 1000000 then raise exception 'invalid threshold' using errcode = '22023'; end if;
  insert into public.store_credit_balances (store_id, low_balance_cents) values (v_store, p_cents)
  on conflict (store_id) do update set low_balance_cents = excluded.low_balance_cents, updated_at = now();
end;
$$;
revoke all on function public.set_store_credit_alert(bigint) from public, anon;
grant execute on function public.set_store_credit_alert(bigint) to authenticated;

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information', 'payout.created',
  'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled', 'support.message', 'store.payout_changed',
  'document.flagged', 'collection.promise_broken', 'upload.received', 'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided', 'announcement.new',
  'task.due', 'material.new', 'approval.expiring', 'agreement.proposal_accepted', 'application.transferred', 'board.post',
  'customer.rating', 'lgpd.request', 'lgpd.due', 'sensitive.action', 'customer.unrecognized', 'credit.low_balance']));

-- Same body as 202611040068 plus the alert when a debit takes the balance below the store threshold.
create or replace function private.store_credit_move(p_store_id uuid, p_kind text, p_amount_cents bigint,
  p_consultation_id uuid, p_topup_id uuid, p_reason text, p_actor uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_balance bigint; v_threshold bigint;
begin
  insert into public.store_credit_balances (store_id) values (p_store_id) on conflict (store_id) do nothing;
  select balance_cents, low_balance_cents into v_balance, v_threshold from public.store_credit_balances where store_id = p_store_id for update;
  if v_balance + p_amount_cents < 0 then raise exception 'saldo_insuficiente' using errcode = 'P0001'; end if;
  update public.store_credit_balances set balance_cents = v_balance + p_amount_cents, updated_at = now()
  where store_id = p_store_id returning balance_cents into v_balance;
  insert into public.store_credit_ledger (store_id, kind, amount_cents, balance_after_cents, consultation_id, topup_id, reason, created_by)
  values (p_store_id, p_kind, p_amount_cents, v_balance, p_consultation_id, p_topup_id, p_reason, p_actor);
  if p_amount_cents < 0 and v_threshold > 0 and v_balance < v_threshold and v_balance - p_amount_cents >= v_threshold then
    perform private.notify_store(p_store_id, 'credit.low_balance', '/loja/consultas', null,
      jsonb_build_object('balance_cents', v_balance, 'threshold_cents', v_threshold));
  end if;
  return v_balance;
end; $$;
revoke all on function private.store_credit_move(uuid, text, bigint, uuid, uuid, text, uuid) from public, anon, authenticated;
