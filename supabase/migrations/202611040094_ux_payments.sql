-- Payments UX wave. Money in integer cents, rates in basis points, every total computed here.
-- 1. Payment link without login in the reminders (secret token per message, only its SHA-256 stored, 7 days).
--    Installments without a boleto get reminders too while the bank Pix is configured (p_pix from the cron).
-- 2. One Pix for several overdue installments of a purchase (app and payment link). Each installment is settled
--    by private.settle_installment (store payout = its principal share); amount or installment changes go to review.
-- 3. "Payout sent" notice to the store (in-app now, push sent by the payouts cron).
-- 4. Daily grouped payouts per store (platform setting, default off): one transfer per store per day.
-- 5. Promise follow-up: reminder to the customer on the promised day; not paid by the end of the day = broken.
-- 6. Agreement offers in the customer app (fixed rules set by an admin); the request waits for a human operator.
-- 7. Store setup fee: warnings 5 and 1 day before the block date, with the fee Pix.

-- ---------------------------------------------------------------------------------------------------------------
-- 0. Notification types: full list of 202611020054 plus payout.completed, fee.block_warning, agreement.offer_requested.
alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information', 'payout.created',
  'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled', 'support.message', 'store.payout_changed',
  'document.flagged', 'collection.promise_broken', 'upload.received', 'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided', 'announcement.new',
  'task.due', 'material.new', 'approval.expiring', 'agreement.proposal_accepted', 'application.transferred', 'board.post',
  'customer.rating', 'lgpd.request', 'lgpd.due', 'sensitive.action', 'customer.unrecognized',
  'payout.completed', 'credit.low_balance', 'fee.block_warning', 'agreement.offer_requested']));

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Payment links. Created only by the reminder workers (service role); the link opens /pagar/<token>.
create table public.payment_links (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  purpose text not null check (purpose in ('reminder', 'promise')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_viewed_at timestamptz,
  view_count integer not null default 0,
  constraint payment_links_sale_same_store foreign key (sale_id, store_id) references public.sales(id, store_id)
);
create index payment_links_sale_idx on public.payment_links (sale_id, created_at desc);
alter table public.payment_links enable row level security;
revoke all on public.payment_links from anon, authenticated;
grant select on public.payment_links to authenticated;
create policy payment_links_operator_read on public.payment_links for select to authenticated
  using ((select private.is_operator()));

-- New link for an active sale; the token is returned once (null when the sale is not active).
create function private.issue_payment_link(p_sale_id uuid, p_purpose text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_store uuid;
  v_token text;
begin
  select store_id into v_store from public.sales where id = p_sale_id and status = 'active';
  if v_store is null then return null; end if;
  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  insert into public.payment_links (store_id, sale_id, token_hash, purpose, expires_at)
  values (v_store, p_sale_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), p_purpose, now() + interval '7 days');
  return v_token;
end;
$$;

-- Sale of a valid link (unexpired, sale still active), or null.
create function private.payment_link_sale(p_token text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.sale_id
  from public.payment_links l
  join public.sales s on s.id = l.sale_id
  where p_token ~ '^[A-Za-z0-9_-]{43}$'
    and l.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and l.expires_at > now() and s.status = 'active';
$$;

-- What the link page shows: first name only, open installments and agreement installments with today's amount.
create function public.pay_link_view(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if v_sale_id is null then return null; end if;
  update public.payment_links set last_viewed_at = now(), view_count = view_count + 1
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  with items as (
    select i.installment_number as number, i.due_on, i.amount_cents,
           (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.amount_cents, i.due_on, v_today) else 0 end)::bigint as updated_cents,
           case when i.boleto_url ~ '^https://' then i.boleto_url end as boleto_url, i.digitable_line,
           (i.provider_charge_id is not null and i.pix_copy_paste is null) as has_boleto_charge
    from public.installments i
    where i.sale_id = v_sale_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null
  ), agreement_items as (
    select ai.number, ai.is_entry, ai.due_on, ai.amount_cents,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint as updated_cents,
           case when ai.boleto_url ~ '^https://' then ai.boleto_url end as boleto_url, ai.digitable_line
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    where ag.sale_id = v_sale_id and ag.status = 'active' and ai.status = 'open'
  )
  select jsonb_build_object(
    'customer_first_name', split_part(c.full_name, ' ', 1), 'protocol', a.protocol, 'description', a.sale_description,
    'store_name', st.name, 'today', v_today,
    'late_fee_bps', ps.late_fee_bps, 'late_interest_monthly_bps', ps.late_interest_monthly_bps,
    'support_phone', ps.support_phone, 'support_email', ps.support_email,
    'installments', coalesce((select jsonb_agg(to_jsonb(x) order by x.number) from items x), '[]'::jsonb),
    'agreement_installments', coalesce((select jsonb_agg(to_jsonb(y) order by y.number) from agreement_items y), '[]'::jsonb),
    'open_cents', (select coalesce(sum(x.updated_cents), 0) from items x) + (select coalesce(sum(y.updated_cents), 0) from agreement_items y),
    'overdue_count', (select count(*) from items x where x.due_on < v_today)
  ) into v_result
  from public.sales s
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = s.store_id
  cross join public.platform_settings ps
  where s.id = v_sale_id and ps.singleton;
  return v_result;
end;
$$;

-- Pix for one installment from the payment link: same rules and amount as portal_installment_pix_target.
create function public.pay_link_installment_pix_target(p_token text, p_number integer)
returns table (
  installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz, has_boleto boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  return query
    select i.id,
           (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.amount_cents, i.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email,
           i.provider_charge_id, i.pix_copy_paste, i.pix_expires_at,
           (i.provider_charge_id is not null and i.pix_copy_paste is null)
    from public.installments i
    join public.sales s on s.id = i.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and i.installment_number = p_number
      and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null;
end;
$$;

-- Pix for one agreement installment from the payment link: same rules and amount as customer_agreement_pix_target.
create function public.pay_link_agreement_pix_target(p_token text, p_number integer)
returns table (
  agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  return query
    select ai.id,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and ai.number = p_number and ag.status = 'active' and ai.status = 'open';
end;
$$;

-- Late reminders: body of 202611010023 with one change, installments without a boleto are scheduled too when the
-- cron says the bank Pix is available (p_pix). Called without arguments it behaves exactly as before.
drop function public.schedule_overdue_reminders();
create function public.schedule_overdue_reminders(p_pix boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_count integer;
  v_more integer;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select * into v_settings from public.platform_settings where singleton;
  -- Only dates from today back to 2 days ago: changing the schedule never floods old debts.
  insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on, reminder_kind)
  select i.store_id, i.id, channel.value, step.on_date, step.kind
  from public.installments as i
  cross join (values ('email'), ('whatsapp')) as channel(value)
  cross join lateral (
    select i.due_on - v_settings.reminder_days_before as on_date, 'before_' || v_settings.reminder_days_before as kind
    where v_settings.reminder_days_before > 0
    union all
    select i.due_on + d, 'overdue_' || d from unnest(v_settings.overdue_reminder_days) as d
  ) as step
  where i.status in ('issued', 'sent', 'overdue', 'scheduled')
    and (i.boleto_url is not null or coalesce(p_pix, false))
    and step.on_date between v_today - 2 and v_today
  on conflict do nothing;
  get diagnostics v_count = row_count;

  insert into public.notification_jobs (store_id, agreement_installment_id, channel, scheduled_on, reminder_kind)
  select ai.store_id, ai.id, channel.value, step.on_date, step.kind
  from public.agreement_installments as ai
  join public.agreements as ag on ag.id = ai.agreement_id and ag.status = 'active'
  cross join (values ('email'), ('whatsapp')) as channel(value)
  cross join lateral (
    select ai.due_on - v_settings.reminder_days_before as on_date, 'before_' || v_settings.reminder_days_before as kind
    where v_settings.reminder_days_before > 0
    union all
    select ai.due_on + d, 'overdue_' || d from unnest(v_settings.overdue_reminder_days) as d
  ) as step
  where ai.status = 'open'
    and (ai.boleto_url is not null or coalesce(p_pix, false))
    and step.on_date between v_today - 2 and v_today
  on conflict do nothing;
  get diagnostics v_more = row_count;
  return v_count + v_more;
end;
$$;

-- Claim: body of 202611010023 plus (a) with p_pix, jobs of active sales without a boleto, only for the last 2 days
-- (old jobs never sent are not flushed), and (b) a fresh payment link per message (pay_token, null without p_pix).
drop function public.claim_due_notification_jobs(text[], integer);
create function public.claim_due_notification_jobs(p_channels text[], p_limit integer default 25, p_pix boolean default false)
returns table (
  job_id uuid, channel text, customer_email text, customer_phone text, customer_name text,
  due_on date, amount_cents bigint, boleto_url text, digitable_line text, protocol text, reminder_kind text, pay_token text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_pix boolean := coalesce(p_pix, false);
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_channels is null or cardinality(p_channels) = 0
    or exists (select 1 from unnest(p_channels) as channels(value) where value not in ('email', 'whatsapp')) then
    raise exception 'invalid notification channels' using errcode = '22023';
  end if;

  update public.notification_jobs
  set status = 'failed', last_error_code = 'delivery_result_unknown', updated_at = now()
  where status = 'sending' and updated_at < now() - interval '15 minutes';

  return query
  with candidates as (
    select j.id
    from public.notification_jobs as j
    left join public.installments as i on i.id = j.installment_id and i.store_id = j.store_id
    left join public.agreement_installments as ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
    left join public.agreements as ag on ag.id = ai.agreement_id
    left join public.sales as sx on sx.id = coalesce(i.sale_id, ag.sale_id)
    where j.status = 'scheduled'
      and j.scheduled_on <= v_today
      and j.channel = any(p_channels)
      and (
        (i.id is not null and i.status in ('issued', 'sent', 'overdue') and i.boleto_url is not null)
        or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is not null)
        or (v_pix and j.scheduled_on >= v_today - 2 and sx.status = 'active' and (
          (i.id is not null and i.status in ('scheduled', 'issued', 'sent', 'overdue') and i.boleto_url is null)
          or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is null)))
      )
    order by j.scheduled_on, j.created_at
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    for update of j skip locked
  ), claimed as (
    update public.notification_jobs as j
    set status = 'sending', attempts = j.attempts + 1, updated_at = now()
    from candidates as c
    where j.id = c.id
    returning j.id, j.channel, j.installment_id, j.agreement_installment_id, j.store_id, j.reminder_kind
  )
  select c.id, c.channel, cu.email, cu.phone, cu.full_name,
    coalesce(i.due_on, ai.due_on), coalesce(i.amount_cents, ai.amount_cents),
    coalesce(i.boleto_url, ai.boleto_url), coalesce(i.digitable_line, ai.digitable_line), a.protocol, c.reminder_kind,
    case when v_pix then private.issue_payment_link(s.id, 'reminder') end
  from claimed as c
  left join public.installments as i on i.id = c.installment_id
  left join public.agreement_installments as ai on ai.id = c.agreement_installment_id
  left join public.agreements as ag on ag.id = ai.agreement_id
  join public.sales as s on s.id = coalesce(i.sale_id, ag.sale_id) and s.store_id = c.store_id
  join public.applications as a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers as cu on cu.id = a.customer_id and cu.store_id = a.store_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. One Pix for several overdue installments of one purchase. Operators read; only the server attaches.
create table public.installment_bundles (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null,
  status text not null default 'open' check (status in ('open', 'replaced', 'paid')),
  amount_cents bigint not null check (amount_cents > 0),
  installment_ids uuid[] not null check (cardinality(installment_ids) between 2 and 48),
  items jsonb not null,
  charge_id text not null unique check (length(charge_id) <= 120),
  pix_copy_paste text not null check (length(pix_copy_paste) <= 1000),
  charge_expires_at timestamptz not null,
  paid_at timestamptz,
  paid_amount_cents bigint,
  created_at timestamptz not null default now(),
  constraint installment_bundles_sale_same_store foreign key (sale_id, store_id) references public.sales(id, store_id)
);
create index installment_bundles_sale_idx on public.installment_bundles (sale_id, created_at desc);
create unique index installment_bundles_one_open on public.installment_bundles (sale_id) where status = 'open';
alter table public.installment_bundles enable row level security;
revoke all on public.installment_bundles from anon, authenticated;
grant select on public.installment_bundles to authenticated;
create policy installment_bundles_operator_read on public.installment_bundles for select to authenticated
  using ((select private.is_operator()));

-- Quote for the chosen installment numbers of an active sale: all must be open, outside agreements and overdue
-- (2 to 48, no repeats). Each item = amount + late charges as of today. Null when anything does not match.
-- Carries the active Pix when it still covers the same installments with today's amount.
create function private.bundle_quote(p_sale_id uuid, p_numbers integer[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_numbers integer[];
  v_sale record;
  v_items jsonb;
  v_ids uuid[];
  v_total bigint;
  v_count integer;
  v_charge public.installment_bundles;
  v_last text;
begin
  select array_agg(distinct n order by n) into v_numbers from unnest(p_numbers) as n where n between 1 and 48;
  if p_numbers is null or v_numbers is null or cardinality(v_numbers) <> cardinality(p_numbers) or cardinality(v_numbers) < 2 then
    return null;
  end if;
  select s.id, a.protocol, c.full_name, c.cpf, c.email into v_sale
  from public.sales s
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  where s.id = p_sale_id and s.status = 'active';
  if not found then return null; end if;
  select jsonb_agg(jsonb_build_object('installment_id', x.id, 'installment_number', x.installment_number, 'due_on', x.due_on,
           'amount_cents', x.amount_cents, 'late_charges_cents', x.late, 'pay_cents', x.amount_cents + x.late) order by x.installment_number),
         array_agg(x.id order by x.installment_number), sum(x.amount_cents + x.late), count(*)
  into v_items, v_ids, v_total, v_count
  from (
    select i.id, i.installment_number, i.due_on, i.amount_cents, private.late_charges_cents(i.amount_cents, i.due_on, v_today) as late
    from public.installments i
    where i.sale_id = v_sale.id and i.installment_number = any(v_numbers)
      and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today
  ) x;
  if v_count is distinct from cardinality(v_numbers) then return null; end if;
  select * into v_charge from public.installment_bundles
  where sale_id = v_sale.id and status = 'open' and installment_ids = v_ids and amount_cents = v_total and charge_expires_at > now();
  select charge_id into v_last from public.installment_bundles where sale_id = v_sale.id order by created_at desc limit 1;
  return jsonb_build_object(
    'sale_id', v_sale.id, 'protocol', v_sale.protocol, 'payer_name', v_sale.full_name, 'payer_cpf', v_sale.cpf, 'payer_email', v_sale.email,
    'numbers', to_jsonb(v_numbers), 'items', v_items, 'amount_cents', v_total, 'last_charge_id', v_last,
    'pix_copy_paste', v_charge.pix_copy_paste, 'pix_expires_at', v_charge.charge_expires_at);
end;
$$;

-- Customer app (session token checked here, purchase of the same CPF).
create function public.customer_installment_bundle(p_token text, p_sale_id uuid, p_numbers integer[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and c.cpf = v_cpf
  ) then return null; end if;
  return private.bundle_quote(p_sale_id, p_numbers);
end;
$$;

-- Payment link (the secret link is the credential, like the portal).
create function public.pay_link_bundle(p_token text, p_numbers integer[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  return private.bundle_quote(v_sale_id, p_numbers);
end;
$$;

-- Attaches the bundle Pix (server only). The quote is recomputed here, so the caller cannot choose the amount;
-- an older open bundle of the sale is marked replaced. The same charge twice is a no-op.
create function public.attach_installment_bundle_charge(p_sale_id uuid, p_numbers integer[], p_charge_id text, p_copy_paste text, p_expires_at timestamptz, p_amount_cents bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_quote jsonb;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' then raise exception 'sale is not payable' using errcode = '22023'; end if;
  if exists (select 1 from public.installment_bundles where charge_id = p_charge_id and sale_id = v_sale.id and status = 'open') then return; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  v_quote := private.bundle_quote(v_sale.id, p_numbers);
  if v_quote is null then raise exception 'nothing to pay' using errcode = '22023'; end if;
  if p_amount_cents is distinct from (v_quote->>'amount_cents')::bigint then raise exception 'bundle amount changed' using errcode = '22023'; end if;
  update public.installment_bundles set status = 'replaced' where sale_id = v_sale.id and status = 'open';
  insert into public.installment_bundles (store_id, sale_id, amount_cents, installment_ids, items, charge_id, pix_copy_paste, charge_expires_at)
  values (v_sale.store_id, v_sale.id, p_amount_cents,
    array(select (e->>'installment_id')::uuid from jsonb_array_elements(v_quote->'items') e order by (e->>'installment_number')::integer),
    v_quote->'items', p_charge_id, p_copy_paste, p_expires_at);
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'bundle.pix_created',
    jsonb_build_object('sale_id', v_sale.id, 'amount_cents', p_amount_cents, 'installments', jsonb_array_length(v_quote->'items'), 'expires_at', p_expires_at));
end;
$$;

-- Settles a paid bundle (called by record_provider_payment). Same pattern as private.settle_sale_payoff: each
-- covered installment goes through settle_installment (store payout = its principal share, unchanged) and keeps
-- the amount actually paid for it. Short amount or changed installments are left for operator review.
create function private.settle_installment_bundle(p_bundle_id uuid, p_amount_cents bigint, p_paid_at timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bundle public.installment_bundles;
  v_sale public.sales;
  v_item jsonb;
begin
  select * into v_bundle from public.installment_bundles where id = p_bundle_id for update;
  if v_bundle.status = 'paid' then return 'already_paid'; end if;
  select * into v_sale from public.sales where id = v_bundle.sale_id for update;
  if p_amount_cents < v_bundle.amount_cents then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
      jsonb_build_object('bundle_id', v_bundle.id, 'expected_cents', v_bundle.amount_cents, 'received_cents', p_amount_cents));
    return 'amount_below_bundle';
  end if;
  perform 1 from public.installments where id = any(v_bundle.installment_ids) order by installment_number for update;
  if v_sale.status <> 'active'
    or (select count(*) from public.installments
        where id = any(v_bundle.installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled') and agreement_id is null)
       <> cardinality(v_bundle.installment_ids) then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, null, 'payment.needs_review',
      jsonb_build_object('bundle_id', v_bundle.id, 'charge_id', v_bundle.charge_id, 'outcome', 'bundle_installments_changed', 'received_cents', p_amount_cents));
    return 'bundle_installments_changed';
  end if;
  for v_item in select value from jsonb_array_elements(v_bundle.items) loop
    perform private.settle_installment((v_item->>'installment_id')::uuid, p_paid_at, 'installment.paid', null,
      jsonb_build_object('method', 'bank', 'bundle_id', v_bundle.id));
    update public.installments
    set paid_amount_cents = (v_item->>'pay_cents')::bigint, late_charges_cents = (v_item->>'late_charges_cents')::bigint
    where id = (v_item->>'installment_id')::uuid;
  end loop;
  update public.installment_bundles set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_amount_cents = p_amount_cents where id = v_bundle.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'bundle.paid',
    jsonb_build_object('bundle_id', v_bundle.id, 'sale_id', v_sale.id, 'amount_cents', v_bundle.amount_cents, 'received_cents', p_amount_cents,
      'installments', cardinality(v_bundle.installment_ids)));
  return 'bundle_paid';
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Bank webhook. Exact body of 202611040087 with one change: a charge that is not a payoff is tried as an
--    installment bundle before the agreement installment Pix / unknown_charge fallback.
create or replace function public.record_provider_payment(
  p_provider text,
  p_event_id text,
  p_charge_id text,
  p_amount_cents bigint,
  p_paid_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_installment public.installments;
  v_sale public.sales;
  v_fee public.store_fees;
  v_topup public.store_credit_topups;
  v_payoff_id uuid;
  v_bundle_id uuid;
  v_application_id uuid;
  v_outcome text;
begin
  if p_provider is null or p_event_id is null or p_charge_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;

  insert into public.provider_webhook_events (provider, event_id, charge_id, amount_cents)
  values (p_provider, p_event_id, left(p_charge_id, 120), p_amount_cents)
  on conflict (provider, event_id) do nothing
  returning id into v_event_id;
  if v_event_id is null then return 'duplicate'; end if;

  select * into v_installment from public.installments where provider_charge_id = p_charge_id for update;
  if found then
    select application_id into v_application_id from public.sales where id = v_installment.sale_id;
    if v_installment.status = 'paid' then
      v_outcome := 'already_paid';
    elsif v_installment.status = 'cancelled' then
      v_outcome := 'installment_cancelled';
    elsif p_amount_cents < v_installment.amount_cents then
      v_outcome := 'amount_below_installment';
      insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
      values (v_installment.store_id, v_application_id, null, 'payment.amount_mismatch',
        jsonb_build_object('installment_id', v_installment.id, 'expected_cents', v_installment.amount_cents, 'received_cents', p_amount_cents));
    else
      perform private.settle_installment(v_installment.id, p_paid_at, 'installment.paid', null, jsonb_build_object('method', 'bank'));
      -- Amount above the installment = late charges kept by CredMaisPay (the payout is unchanged).
      update public.installments set paid_amount_cents = p_amount_cents, late_charges_cents = greatest(p_amount_cents - v_installment.amount_cents, 0) where id = v_installment.id;
      v_outcome := 'installment_paid';
    end if;
  else
    select * into v_sale from public.sales where entry_charge_id = p_charge_id for update;
    if found then
      if v_sale.entry_status = 'paid' then
        v_outcome := 'already_paid';
      elsif v_sale.entry_status <> 'pending' then
        v_outcome := 'entry_not_pending';
      elsif p_amount_cents < v_sale.entry_cents then
        v_outcome := 'amount_below_entry';
        insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
        values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
          jsonb_build_object('sale_id', v_sale.id, 'expected_cents', v_sale.entry_cents, 'received_cents', p_amount_cents));
      else
        perform private.settle_entry(v_sale.id, p_paid_at, 'entry.paid', null, jsonb_build_object('method', 'bank'));
        v_outcome := 'entry_paid';
      end if;
    else
      select * into v_fee from public.store_fees where charge_id = p_charge_id for update;
      if found then
        if v_fee.status = 'paid' then
          v_outcome := 'already_paid';
        elsif v_fee.status <> 'open' then
          v_outcome := 'fee_not_open';
        elsif p_amount_cents < v_fee.amount_cents then
          v_outcome := 'amount_below_fee';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_fee.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('fee_id', v_fee.id, 'expected_cents', v_fee.amount_cents, 'received_cents', p_amount_cents));
        else
          update public.store_fees set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_method = 'bank' where id = v_fee.id;
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_fee.store_id, null, 'fee.paid', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'method', 'bank'));
          v_outcome := 'fee_paid';
        end if;
      else
        select * into v_topup from public.store_credit_topups where charge_id = p_charge_id for update;
        if not found then
          select id into v_payoff_id from public.sale_payoffs where charge_id = p_charge_id;
          if v_payoff_id is null then
            -- Only change from 202611040087: installment bundle Pix, then the agreement installment Pix.
            select id into v_bundle_id from public.installment_bundles where charge_id = p_charge_id;
            if v_bundle_id is null then
              v_outcome := coalesce(private.settle_agreement_installment_pix(p_charge_id, p_amount_cents, p_paid_at), 'unknown_charge');
            else
              v_outcome := private.settle_installment_bundle(v_bundle_id, p_amount_cents, p_paid_at);
            end if;
          else
            v_outcome := private.settle_sale_payoff(v_payoff_id, p_amount_cents, p_paid_at);
          end if;
        elsif v_topup.status = 'paid' then
          v_outcome := 'already_paid';
        elsif p_amount_cents < v_topup.amount_cents then
          v_outcome := 'amount_below_topup';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_topup.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('topup_id', v_topup.id, 'expected_cents', v_topup.amount_cents, 'received_cents', p_amount_cents));
        else
          update public.store_credit_topups set status = 'paid', paid_at = coalesce(p_paid_at, now()) where id = v_topup.id;
          perform private.store_credit_move(v_topup.store_id, 'topup', v_topup.amount_cents, null, v_topup.id, null, null);
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_topup.store_id, null, 'bureau.topup_paid', jsonb_build_object('topup_id', v_topup.id, 'amount_cents', v_topup.amount_cents));
          v_outcome := 'topup_paid';
        end if;
      end if;
    end if;
  end if;

  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_event_id;
  return v_outcome;
end;
$$;

-- Reconciliation: body of 202611040084 plus the bundle problems (and the bundle store for its charge).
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
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = e.id::text)
  union all
  select 'payout_event', p.transfer_id, p.received_at, null, null, case when p.success then 'payout_completed' else coalesce(p.error_code, 'payout_failed') end, null
  from public.pending_payout_events p
  where p.received_at < now() - interval '1 hour'
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payout_event' and r.ref = p.transfer_id)
  union all
  select 'payout_stuck', p.id::text, p.processing_started_at, null, p.amount_cents, p.last_error_code, p.store_id
  from public.store_payouts p
  where p.status = 'processing' and p.processing_started_at < now() - interval '1 hour'
$$;
revoke all on function private.reconciliation_items() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Daily grouped payouts (off by default) and "payout sent" notices.
alter table public.platform_settings
  add column payout_daily_batch boolean not null default false,
  add column payout_batch_min_cents bigint not null default 0 check (payout_batch_min_cents between 0 and 10000000);

create function public.set_payout_batching(p_enabled boolean, p_min_cents bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_enabled is null or p_min_cents is null or p_min_cents not between 0 and 10000000 then raise exception 'invalid value' using errcode = '22023'; end if;
  update public.platform_settings set payout_daily_batch = p_enabled, payout_batch_min_cents = p_min_cents, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;

-- One bank transfer for the pending payouts of a store on one day. Each payout keeps its own row and links here;
-- its status follows the transfer (processing / completed / failed). The provider transfer id lives on the batch
-- (store_payouts.provider_transfer_id stays unique per single payout).
create table public.store_payout_batches (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  batch_date date not null,
  amount_cents bigint not null check (amount_cents > 0),
  payout_count integer not null check (payout_count > 0),
  status text not null default 'processing' check (status in ('pending', 'processing', 'completed', 'failed')),
  attempts integer not null default 0,
  key_generation integer not null default 0,
  provider_transfer_id text check (length(provider_transfer_id) <= 200),
  last_error_code text check (length(last_error_code) <= 80),
  created_at timestamptz not null default now(),
  processing_started_at timestamptz,
  completed_at timestamptz
);
create unique index store_payout_batches_transfer_unique on public.store_payout_batches (provider_transfer_id) where provider_transfer_id is not null;
-- One live transfer per store per day; a definitive failure does not count, so the payouts can go again.
create unique index store_payout_batches_one_per_day on public.store_payout_batches (store_id, batch_date) where status <> 'failed';
create index store_payout_batches_open_idx on public.store_payout_batches (status, created_at) where status in ('pending', 'processing');
alter table public.store_payout_batches enable row level security;
revoke all on public.store_payout_batches from anon, authenticated;
grant select on public.store_payout_batches to authenticated;
create policy store_payout_batches_read on public.store_payout_batches for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

alter table public.store_payouts add column batch_id uuid references public.store_payout_batches(id);
create index store_payouts_batch_idx on public.store_payouts (batch_id) where batch_id is not null;

-- Copies the transfer status to its payouts (never touches completed or cancelled ones).
create function private.apply_payout_batch_status(p_batch_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.store_payouts p
  set status = b.status,
      completed_at = case when b.status = 'completed' then coalesce(p.completed_at, now()) else p.completed_at end,
      last_error_code = b.last_error_code
  from public.store_payout_batches b
  where b.id = p_batch_id and p.batch_id = b.id and p.status not in ('completed', 'cancelled');
$$;

-- Single payouts: body of 202610310015 with "and p.batch_id is null" (a payout of a grouped transfer is never
-- sent alone). Without grouped transfers the result is the same as before.
create or replace function public.claim_store_payouts(p_limit integer default 10)
returns table (
  payout_id uuid, store_id uuid, amount_cents bigint, payout_method text, payout_destination text,
  payout_pix_key_type text, store_name text, protocol text, source text, installment_number integer, key_generation integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.store_payouts p set last_error_code = 'destination_missing'
  from public.stores s
  where s.id = p.store_id and p.status = 'pending' and s.payout_method is null
    and p.last_error_code is distinct from 'destination_missing';

  return query
  with claimed as (
    select p.id from public.store_payouts p
    join public.stores s on s.id = p.store_id
    where p.status = 'pending' and s.payout_method is not null and p.batch_id is null
    order by p.created_at
    limit least(greatest(coalesce(p_limit, 10), 1), 50)
    for update of p skip locked
  ), updated as (
    update public.store_payouts p
    set status = 'processing', attempts = p.attempts + 1, processing_started_at = now(), last_error_code = null
    from claimed c where p.id = c.id
    returning p.*
  )
  select u.id, u.store_id, u.amount_cents, s.payout_method, s.payout_destination, s.payout_pix_key_type,
    s.name, a.protocol, u.source, i.installment_number, u.key_generation
  from updated u
  join public.stores s on s.id = u.store_id
  join public.sales sa on sa.id = u.sale_id
  join public.applications a on a.id = sa.application_id
  left join public.installments i on i.id = u.installment_id;
end;
$$;

-- Grouped transfers to send now: (a) transfers an operator asked to retry (same key), always; (b) with the setting
-- on, one new transfer per store with no live transfer today, for the sum of its pending payouts (at least the
-- minimum; below it the payouts wait). Serialized, and the sum is taken from exactly the rows it locks and links.
create function public.claim_store_payout_batches(p_limit integer default 10)
returns table (
  batch_id uuid, store_id uuid, amount_cents bigint, payout_method text, payout_destination text,
  payout_pix_key_type text, store_name text, payout_count integer, key_generation integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 50);
  v_claimed uuid[] := '{}';
  v_batch uuid;
  v_store uuid;
  v_ids uuid[];
  v_total bigint;
  v_count integer;
  v_updated integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('public.store_payout_batches'));

  for v_batch in
    select b.id from public.store_payout_batches b where b.status = 'pending' order by b.created_at limit v_limit for update of b skip locked
  loop
    update public.store_payout_batches set status = 'processing', attempts = attempts + 1, processing_started_at = now(), last_error_code = null where id = v_batch;
    update public.store_payouts set attempts = attempts + 1, processing_started_at = now() where batch_id = v_batch and status = 'pending';
    perform private.apply_payout_batch_status(v_batch);
    v_claimed := v_claimed || v_batch;
  end loop;

  select * into v_settings from public.platform_settings where singleton;
  if v_settings.payout_daily_batch then
    update public.store_payouts p set last_error_code = 'destination_missing'
    from public.stores s
    where s.id = p.store_id and p.status = 'pending' and p.batch_id is null and s.payout_method is null
      and p.last_error_code is distinct from 'destination_missing';

    for v_store in
      select p.store_id
      from public.store_payouts p
      join public.stores s on s.id = p.store_id
      where p.status = 'pending' and p.batch_id is null and s.payout_method is not null
        and not exists (select 1 from public.store_payout_batches b where b.store_id = p.store_id and b.batch_date = v_today and b.status <> 'failed')
      group by p.store_id
      order by min(p.created_at)
    loop
      exit when cardinality(v_claimed) >= v_limit;
      with locked as (
        select p.id, p.amount_cents from public.store_payouts p
        where p.store_id = v_store and p.status = 'pending' and p.batch_id is null
        for update of p
      )
      select array_agg(l.id), sum(l.amount_cents)::bigint, count(*)::integer into v_ids, v_total, v_count from locked l;
      continue when v_ids is null or v_total < greatest(v_settings.payout_batch_min_cents, 1);
      insert into public.store_payout_batches (store_id, batch_date, amount_cents, payout_count, status, attempts, processing_started_at)
      values (v_store, v_today, v_total, v_count, 'processing', 1, now())
      returning id into v_batch;
      update public.store_payouts
      set batch_id = v_batch, status = 'processing', attempts = attempts + 1, processing_started_at = now(), last_error_code = null
      where id = any(v_ids) and status = 'pending' and batch_id is null;
      get diagnostics v_updated = row_count;
      if v_updated <> v_count then raise exception 'payout batch changed while grouping' using errcode = '40001'; end if;
      v_claimed := v_claimed || v_batch;
    end loop;
  end if;

  return query
  select b.id, b.store_id, b.amount_cents, s.payout_method, s.payout_destination, s.payout_pix_key_type, s.name, b.payout_count, b.key_generation
  from public.store_payout_batches b
  join public.stores s on s.id = b.store_id
  where b.id = any(v_claimed);
end;
$$;

-- Result of a grouped transfer from the worker: same rules as finish_store_payout, applied to every linked payout.
create function public.finish_store_payout_batch(p_batch_id uuid, p_outcome text, p_transfer_id text default null, p_error_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending public.pending_payout_events;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_outcome not in ('completed', 'processing', 'failed') then
    raise exception 'invalid payout outcome' using errcode = '22023';
  end if;
  update public.store_payout_batches
  set status = p_outcome,
      provider_transfer_id = coalesce(p_transfer_id, provider_transfer_id),
      last_error_code = left(p_error_code, 80),
      completed_at = case when p_outcome = 'completed' then now() else completed_at end
  where id = p_batch_id and status = 'processing';
  if not found then raise exception 'batch not processing' using errcode = 'P0002'; end if;

  if p_outcome = 'processing' and p_transfer_id is not null then
    delete from public.pending_payout_events where transfer_id = p_transfer_id returning * into v_pending;
    if found then
      update public.store_payout_batches
      set status = case when v_pending.success then 'completed' else 'failed' end,
          completed_at = case when v_pending.success then now() else null end,
          last_error_code = case when v_pending.success then null else coalesce(v_pending.error_code, 'payout_failed') end
      where id = p_batch_id;
    end if;
  end if;
  perform private.apply_payout_batch_status(p_batch_id);
end;
$$;

-- Bank payout webhook: body of 202610310015 with one change, a transfer id that is not a single payout is looked
-- up among the grouped transfers before being kept as pending_transfer_match.
create or replace function public.record_payout_event(p_provider text, p_event_id text, p_transfer_id text, p_success boolean, p_error_code text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_payout public.store_payouts;
  v_batch public.store_payout_batches;
  v_outcome text;
begin
  insert into public.provider_webhook_events (provider, event_id)
  values (p_provider, p_event_id)
  on conflict (provider, event_id) do nothing
  returning id into v_event_id;
  if v_event_id is null then return 'duplicate'; end if;

  select * into v_payout from public.store_payouts where provider_transfer_id = p_transfer_id for update;
  if not found then
    select * into v_batch from public.store_payout_batches where provider_transfer_id = p_transfer_id for update;
    if not found then
      insert into public.pending_payout_events (transfer_id, success, error_code)
      values (p_transfer_id, p_success, left(p_error_code, 80))
      on conflict (transfer_id) do update set success = excluded.success, error_code = excluded.error_code, received_at = now();
      v_outcome := 'pending_transfer_match';
    elsif v_batch.status = 'completed' then
      v_outcome := 'already_completed';
    elsif p_success then
      update public.store_payout_batches set status = 'completed', completed_at = now(), last_error_code = null where id = v_batch.id;
      perform private.apply_payout_batch_status(v_batch.id);
      v_outcome := 'batch_completed';
    else
      update public.store_payout_batches set status = 'failed', last_error_code = left(coalesce(p_error_code, 'payout_failed'), 80) where id = v_batch.id;
      perform private.apply_payout_batch_status(v_batch.id);
      v_outcome := 'batch_failed';
    end if;
  elsif v_payout.status = 'completed' then
    v_outcome := 'already_completed';
  elsif p_success then
    update public.store_payouts set status = 'completed', completed_at = now(), last_error_code = null where id = v_payout.id;
    v_outcome := 'payout_completed';
  else
    update public.store_payouts set status = 'failed', last_error_code = left(coalesce(p_error_code, 'payout_failed'), 80) where id = v_payout.id;
    v_outcome := 'payout_failed';
  end if;

  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_event_id;
  return v_outcome;
end;
$$;

-- Retry: body of 202611010025 (finance) plus grouped transfers. A stuck transfer is sent again whole with the same
-- key (never one payout alone); after a definitive failure the payout leaves the transfer and is sent again.
create or replace function public.retry_store_payout(p_payout_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.store_payouts;
  v_batch public.store_payout_batches;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_payout from public.store_payouts where id = p_payout_id for update;
  if not found or v_payout.status not in ('failed', 'processing') then
    raise exception 'payout cannot be retried' using errcode = '22023';
  end if;
  if v_payout.batch_id is not null then
    select * into v_batch from public.store_payout_batches where id = v_payout.batch_id for update;
    if v_batch.status = 'processing' then
      update public.store_payout_batches set status = 'pending', last_error_code = null where id = v_batch.id;
      perform private.apply_payout_batch_status(v_batch.id);
    elsif v_batch.status = 'failed' then
      update public.store_payouts
      set batch_id = null, status = 'pending', last_error_code = null, key_generation = key_generation + 1
      where id = v_payout.id;
    else
      raise exception 'payout cannot be retried' using errcode = '22023';
    end if;
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested',
      jsonb_build_object('payout_id', v_payout.id, 'previous_status', v_payout.status, 'batch_id', v_batch.id, 'batch_status', v_batch.status));
    return;
  end if;
  update public.store_payouts
  set status = 'pending', last_error_code = null,
      key_generation = key_generation + case when v_payout.status = 'failed' then 1 else 0 end
  where id = v_payout.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested', jsonb_build_object('payout_id', v_payout.id, 'previous_status', v_payout.status));
end;
$$;

-- "Payout sent" notices: in-app notification now; the payouts cron claims the row and sends the push.
create table public.store_payout_notices (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  payout_id uuid unique references public.store_payouts(id),
  batch_id uuid unique references public.store_payout_batches(id),
  amount_cents bigint not null check (amount_cents > 0),
  payout_count integer not null default 1 check (payout_count > 0),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint store_payout_notices_one_source check ((payout_id is null) <> (batch_id is null))
);
create index store_payout_notices_unsent_idx on public.store_payout_notices (created_at) where sent_at is null;
alter table public.store_payout_notices enable row level security;
revoke all on public.store_payout_notices from anon, authenticated;
grant select on public.store_payout_notices to authenticated;
create policy store_payout_notices_operator_read on public.store_payout_notices for select to authenticated
  using ((select private.is_operator()));

create function private.notice_payout_completed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application uuid;
begin
  if new.status <> 'completed' or old.status = 'completed' then return new; end if;
  if tg_table_name = 'store_payouts' then
    -- Payouts of a grouped transfer are announced once, by the transfer.
    if new.batch_id is not null then return new; end if;
    select application_id into v_application from public.sales where id = new.sale_id;
    insert into public.store_payout_notices (store_id, payout_id, amount_cents) values (new.store_id, new.id, new.amount_cents) on conflict do nothing;
    perform private.notify_store(new.store_id, 'payout.completed', '/loja/repasses', v_application,
      jsonb_build_object('amount_cents', new.amount_cents, 'count', 1));
  else
    insert into public.store_payout_notices (store_id, batch_id, amount_cents, payout_count)
    values (new.store_id, new.id, new.amount_cents, new.payout_count) on conflict do nothing;
    perform private.notify_store(new.store_id, 'payout.completed', '/loja/repasses', null,
      jsonb_build_object('amount_cents', new.amount_cents, 'count', new.payout_count));
  end if;
  return new;
end;
$$;
create trigger store_payouts_notice_completed after update of status on public.store_payouts
  for each row execute function private.notice_payout_completed();
create trigger store_payout_batches_notice_completed after update of status on public.store_payout_batches
  for each row execute function private.notice_payout_completed();

-- Notices to push (claimed once; older than 2 days are skipped, so a push outage never sends a burst later).
create function public.claim_payout_notices(p_limit integer default 50)
returns table (notice_id uuid, store_id uuid, amount_cents bigint, payout_count integer)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
  update public.store_payout_notices n set sent_at = now()
  where n.id in (
    select x.id from public.store_payout_notices x
    where x.sent_at is null and x.created_at > now() - interval '2 days'
    order by x.created_at limit least(greatest(coalesce(p_limit, 50), 1), 200)
    for update skip locked
  )
  returning n.id, n.store_id, n.amount_cents, n.payout_count;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Promise follow-up. 'broken' = not paid by the end of the promised day (set by close_due_promises).
alter table public.collection_contacts add column promise_reminded_at timestamptz;
alter table public.collection_contacts drop constraint collection_contacts_promise_status_check;
alter table public.collection_contacts add constraint collection_contacts_promise_status_check
  check (promise_status in ('open', 'kept', 'cancelled', 'broken'));

-- Customers whose promise is today (latest contact of the sale, still owing): claimed once, with the open amount
-- as of today, a fresh payment link (p_pix) and the contacts minus their opt-outs.
create function public.claim_promise_reminders(p_limit integer default 50, p_pix boolean default false)
returns table (contact_id uuid, sale_id uuid, customer_name text, phone text, email text, protocol text, open_cents bigint, pay_token text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
  with due as (
    select cc.id from public.collection_contacts cc
    join public.sales s on s.id = cc.sale_id
    where cc.outcome = 'promised' and cc.promise_status = 'open' and cc.promised_on = v_today and cc.promise_reminded_at is null
      and s.status = 'active'
      and not exists (select 1 from public.collection_contacts n where n.sale_id = cc.sale_id and n.created_at > cc.created_at)
      and exists (select 1 from public.installments i where i.sale_id = cc.sale_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on <= v_today)
    order by cc.created_at
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    for update of cc skip locked
  ), marked as (
    update public.collection_contacts c set promise_reminded_at = now() from due d where c.id = d.id
    returning c.id, c.sale_id
  )
  select m.id, m.sale_id, cu.full_name,
    case when exists (select 1 from public.contact_optouts o where o.cpf = cu.cpf and o.channel in ('whatsapp', 'all')) then null else cu.phone end,
    case when exists (select 1 from public.contact_optouts o where o.cpf = cu.cpf and o.channel in ('email', 'all')) then null else cu.email end,
    a.protocol,
    (select coalesce(sum(i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.amount_cents, i.due_on, v_today) else 0 end), 0)
     from public.installments i where i.sale_id = m.sale_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on <= v_today)::bigint,
    case when coalesce(p_pix, false) then private.issue_payment_link(m.sale_id, 'promise') end
  from marked m
  join public.sales s on s.id = m.sale_id
  join public.applications a on a.id = s.application_id
  join public.customers cu on cu.id = a.customer_id;
end;
$$;

-- After the promised day: still owing what was due by that day = broken (back to the top of the collection queue,
-- operators told by notify_broken_promises); nothing left = kept.
create function public.close_due_promises()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_row record;
  v_unpaid boolean;
  v_count integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for v_row in
    select cc.id, cc.sale_id, cc.store_id, cc.promised_on, s.application_id
    from public.collection_contacts cc join public.sales s on s.id = cc.sale_id
    where cc.outcome = 'promised' and cc.promise_status = 'open' and cc.promised_on < v_today
    order by cc.created_at
    limit 500
    for update of cc skip locked
  loop
    v_unpaid := exists (
      select 1 from public.installments i join public.sales s on s.id = i.sale_id
      where i.sale_id = v_row.sale_id and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on <= v_row.promised_on);
    update public.collection_contacts
    set promise_status = case when v_unpaid then 'broken' else 'kept' end, promise_closed_at = now(),
        promise_close_reason = case when v_unpaid then 'Não pago até o fim do dia combinado' else 'Pago até o dia combinado' end,
        broken_notified_at = case when v_unpaid then broken_notified_at else coalesce(broken_notified_at, now()) end
    where id = v_row.id;
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_row.store_id, v_row.application_id, null, case when v_unpaid then 'collection.promise_broken' else 'collection.promise_kept' end,
      jsonb_build_object('contact_id', v_row.id, 'promised_on', v_row.promised_on));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Collection queue: body of 202611010041 with the promise status. A kept or cancelled promise is no longer shown
-- as broken, and only an open promise keeps the customer out of the queue until its date.
create or replace function public.collection_queue_today()
returns table (sale_id uuid, application_id uuid, store_name text, customer_name text, phone text, overdue_cents bigint, overdue_count bigint,
  max_days_late integer, last_contact_at timestamptz, promised_on date, broken_promise boolean, priority integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with overdue as (
    select i.sale_id, sum(i.amount_cents)::bigint as cents, count(*) as items, max(v_today - i.due_on) as days
    from public.installments i join public.sales s on s.id = i.sale_id
    where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today
    group by i.sale_id
  ), contact as (
    select distinct on (cc.sale_id) cc.sale_id, cc.created_at, cc.promised_on, cc.promise_status
    from public.collection_contacts cc order by cc.sale_id, cc.created_at desc
  )
  select o.sale_id, s.application_id, st.name, c.full_name, c.phone, o.cents, o.items, o.days, ct.created_at, ct.promised_on,
    coalesce(ct.promised_on < v_today and ct.promise_status in ('open', 'broken'), false),
    (case when ct.promised_on < v_today and ct.promise_status in ('open', 'broken') then 1000 else 0 end
     + case when ct.promised_on = v_today then 800 else 0 end
     + case when ct.created_at is null then 300 when ct.created_at < now() - interval '3 days' then 200 else 0 end
     + least(o.days, 120) * 3)::integer
  from overdue o
  join public.sales s on s.id = o.sale_id
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = s.store_id
  left join contact ct on ct.sale_id = o.sale_id
  where not (ct.promised_on is not null and ct.promised_on > v_today and ct.promise_status = 'open')
    and not exists (select 1 from public.agreements ag where ag.sale_id = o.sale_id and ag.status = 'active')
  order by 12 desc, o.cents desc
  limit 200;
end; $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Agreement offers in the customer app. Fixed rules (admin); the request is an accepted proposal of origin
--    'customer' that an operator turns into the agreement with confirm_agreement_proposal (human decision).
alter table public.platform_settings
  add column agreement_offers_enabled boolean not null default false,
  add column agreement_offer_max_installments integer not null default 3 check (agreement_offer_max_installments between 2 and 24),
  add column agreement_offer_min_part_cents bigint not null default 5000 check (agreement_offer_min_part_cents between 100 and 10000000),
  add column agreement_offer_max_overdue_days integer not null default 90 check (agreement_offer_max_overdue_days between 1 and 720),
  add column agreement_offer_discount_bps integer not null default 0 check (agreement_offer_discount_bps between 0 and 10000);

create function public.set_agreement_offer_rules(p_enabled boolean, p_max_installments integer, p_min_part_cents bigint, p_max_overdue_days integer, p_discount_bps integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_enabled is null or p_max_installments is null or p_max_installments not between 2 and 24 or p_min_part_cents is null
    or p_min_part_cents not between 100 and 10000000 or p_max_overdue_days is null or p_max_overdue_days not between 1 and 720
    or p_discount_bps is null or p_discount_bps not between 0 and 10000 then
    raise exception 'invalid value' using errcode = '22023';
  end if;
  update public.platform_settings
  set agreement_offers_enabled = p_enabled, agreement_offer_max_installments = p_max_installments, agreement_offer_min_part_cents = p_min_part_cents,
      agreement_offer_max_overdue_days = p_max_overdue_days, agreement_offer_discount_bps = p_discount_bps,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;

alter table public.agreement_proposals alter column created_by drop not null;
alter table public.agreement_proposals add column origin text not null default 'operator' check (origin in ('operator', 'customer'));
alter table public.agreement_proposals add constraint agreement_proposals_author check (origin = 'customer' or created_by is not null);

-- Offer for one sale: every open overdue installment outside agreements, oldest at most N days late, no active
-- agreement. Total = original + late charges - discount on the late charges (same formula as create_agreement,
-- discount capped by agreement_max_discount_bps), no new interest; 2..N parts of at least the minimum each.
create function private.agreement_offer_quote(p_sale_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_sale record;
  v_ids uuid[];
  v_original bigint;
  v_late bigint;
  v_oldest date;
  v_discount_bps integer;
  v_discount bigint;
  v_total bigint;
  v_options jsonb;
begin
  select * into v_settings from public.platform_settings where singleton;
  if not coalesce(v_settings.agreement_offers_enabled, false) then return null; end if;
  select s.id, s.store_id, s.application_id, a.protocol, a.sale_description into v_sale
  from public.sales s join public.applications a on a.id = s.application_id
  where s.id = p_sale_id and s.status = 'active'
    and not exists (select 1 from public.agreements g where g.sale_id = s.id and g.status = 'active');
  if not found then return null; end if;
  select array_agg(i.id order by i.installment_number), sum(i.amount_cents), sum(private.late_charges_cents(i.amount_cents, i.due_on, v_today)), min(i.due_on)
  into v_ids, v_original, v_late, v_oldest
  from public.installments i
  where i.sale_id = v_sale.id and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today;
  if v_ids is null or v_today - v_oldest > v_settings.agreement_offer_max_overdue_days then return null; end if;
  v_discount_bps := least(v_settings.agreement_offer_discount_bps, v_settings.agreement_max_discount_bps);
  v_discount := round(v_late::numeric * v_discount_bps / 10000)::bigint;
  v_total := v_original + v_late - v_discount;
  select jsonb_agg(jsonb_build_object('count', n, 'part_cents', ceil(v_total::numeric / n)::bigint) order by n) into v_options
  from generate_series(2, v_settings.agreement_offer_max_installments) as n
  where ceil(v_total::numeric / n) >= v_settings.agreement_offer_min_part_cents;
  if v_options is null then return null; end if;
  return jsonb_build_object(
    'sale_id', v_sale.id, 'store_id', v_sale.store_id, 'application_id', v_sale.application_id, 'protocol', v_sale.protocol, 'product', v_sale.sale_description,
    'installment_ids', to_jsonb(v_ids), 'installments', cardinality(v_ids), 'original_cents', v_original, 'late_charges_cents', v_late,
    'discount_bps', v_discount_bps, 'discount_cents', v_discount, 'total_cents', v_total, 'first_due_on', v_today + 7, 'options', v_options);
end;
$$;

-- Offers the signed-in customer sees (session checked). A sale with an operator proposal waiting for an answer is
-- left out (the app shows that proposal); "requested" marks a request already waiting for the operator.
create function public.customer_agreement_offers(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((
    select jsonb_agg((x.q - 'installment_ids' - 'store_id' - 'application_id')
      || jsonb_build_object('requested', exists (select 1 from public.agreement_proposals p where p.sale_id = s.id and p.origin = 'customer' and p.status = 'accepted'))
      order by s.created_at)
    from public.sales s
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    cross join lateral (select private.agreement_offer_quote(s.id) as q) x
    where c.cpf = v_cpf and s.status = 'active' and x.q is not null
      and not exists (select 1 from public.agreement_proposals p where p.sale_id = s.id and p.status = 'pending' and p.expires_at > now())
  ), '[]'::jsonb);
end;
$$;

-- One-tap request of an offer: recomputed here; the count must be one of the offered options.
create function public.customer_request_agreement_offer(p_token text, p_sale_id uuid, p_count integer)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_name text;
  v_quote jsonb;
  v_total bigint;
  v_id uuid;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  select c.full_name into v_name
  from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where s.id = p_sale_id and c.cpf = v_cpf;
  if not found then return 'not_found'; end if;
  perform 1 from public.sales where id = p_sale_id for update;
  if exists (select 1 from public.agreement_proposals where sale_id = p_sale_id and origin = 'customer' and status = 'accepted') then return 'already_requested'; end if;
  if exists (select 1 from public.agreement_proposals where sale_id = p_sale_id and status = 'pending' and expires_at > now()) then return 'proposal_pending'; end if;
  v_quote := private.agreement_offer_quote(p_sale_id);
  if v_quote is null then return 'not_available'; end if;
  if p_count is null or not exists (select 1 from jsonb_array_elements(v_quote->'options') o where (o->>'count')::integer = p_count) then return 'invalid_option'; end if;
  v_total := (v_quote->>'total_cents')::bigint;
  insert into public.agreement_proposals (sale_id, store_id, installment_ids, discount_bps, entry_cents, installment_count, first_due_on,
    total_cents, part_cents, note, created_by, origin, status, answered_at)
  values (p_sale_id, (v_quote->>'store_id')::uuid, array(select jsonb_array_elements_text(v_quote->'installment_ids')::uuid),
    (v_quote->>'discount_bps')::integer, 0, p_count, (v_quote->>'first_due_on')::date, v_total, ceil(v_total::numeric / p_count)::bigint,
    'Pedido pelo cliente no app (oferta pronta)', null, 'customer', 'accepted', now())
  returning id into v_id;
  perform private.notify_operators((v_quote->>'store_id')::uuid, 'agreement.offer_requested', '/operador/cobranca-hoje',
    (v_quote->>'application_id')::uuid, jsonb_build_object('name', v_name, 'count', p_count, 'total_cents', v_total));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values ((v_quote->>'store_id')::uuid, (v_quote->>'application_id')::uuid, null, 'agreement.offer_requested',
    jsonb_build_object('proposal_id', v_id, 'count', p_count, 'total_cents', v_total, 'discount_bps', (v_quote->>'discount_bps')::integer));
  return 'requested';
end;
$$;

-- Withdraw: body of 202611040064 plus customer requests (accepted, origin 'customer'), which the operator declines.
create or replace function public.withdraw_agreement_proposal(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.agreement_proposals; v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.agreement_proposals where id = p_id for update;
  if not found then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if v_row.status <> 'pending' and not (v_row.status = 'accepted' and v_row.origin = 'customer') then
    raise exception 'proposal is not pending' using errcode = '22023';
  end if;
  update public.agreement_proposals set status = 'expired' where id = v_row.id;
  select application_id into v_application_id from public.sales where id = v_row.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_row.store_id, v_application_id, (select auth.uid()), 'agreement.proposal_withdrawn',
    jsonb_build_object('proposal_id', v_row.id, 'total_cents', v_row.total_cents, 'reason', trim(p_reason), 'origin', v_row.origin));
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 7. Setup fee block warnings. Block day = first day private.store_is_blocked is true:
--    greatest(due_on, creation day) + setup_block_days + 1. Each warning (5 and 1 day before) is claimed once.
create table public.store_fee_warnings (
  fee_id uuid not null references public.store_fees(id),
  days_before smallint not null check (days_before in (1, 5)),
  store_id uuid not null references public.stores(id),
  block_on date not null,
  created_at timestamptz not null default now(),
  primary key (fee_id, days_before)
);
alter table public.store_fee_warnings enable row level security;
revoke all on public.store_fee_warnings from anon, authenticated;
grant select on public.store_fee_warnings to authenticated;
create policy store_fee_warnings_operator_read on public.store_fee_warnings for select to authenticated
  using ((select private.is_operator()));

create function public.claim_store_fee_warnings()
returns table (fee_id uuid, store_id uuid, store_name text, amount_cents bigint, block_on date, days_before integer)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
  with due as (
    select f.id, f.store_id, f.amount_cents,
           greatest(f.due_on, (f.created_at at time zone 'America/Sao_Paulo')::date) + s.setup_block_days + 1 as block_on
    from public.store_fees f
    cross join public.platform_settings s
    join public.stores st on st.id = f.store_id
    where s.singleton and f.kind = 'setup' and f.status = 'open' and st.active
  ), inserted as (
    insert into public.store_fee_warnings (fee_id, days_before, store_id, block_on)
    select d.id, (d.block_on - v_today)::smallint, d.store_id, d.block_on
    from due d
    where d.block_on - v_today in (1, 5)
      and not exists (select 1 from public.store_controls c where c.store_id = d.store_id and c.unblocked_until >= d.block_on)
    on conflict do nothing
    returning fee_id, days_before, store_id, block_on
  ), notified as (
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
    select m.user_id, i.store_id, 'fee.block_warning', '/loja/mensalidade',
      jsonb_build_object('block_on', i.block_on, 'days', i.days_before, 'amount_cents', f.amount_cents)
    from inserted i
    join public.store_fees f on f.id = i.fee_id
    join public.user_memberships m on m.store_id = i.store_id and m.active and m.role = 'store_admin'
    returning 1
  )
  select i.fee_id, i.store_id, st.name, f.amount_cents, i.block_on, i.days_before::integer
  from inserted i
  join public.store_fees f on f.id = i.fee_id
  join public.stores st on st.id = i.store_id;
end;
$$;

-- Banner in the store panel: open setup fee whose block day is 1 to 5 days away, with the active Pix if any.
create function public.store_fee_block_warning()
returns table (fee_id uuid, amount_cents bigint, block_on date, pix_copy_paste text, charge_expires_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_store uuid := (select private.current_store_id());
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_store is null then return; end if;
  return query
  select x.id, x.amount_cents, x.block_on, case when x.charge_expires_at > now() then x.pix_copy_paste end, x.charge_expires_at
  from (
    select f.id, f.amount_cents, f.pix_copy_paste, f.charge_expires_at,
           greatest(f.due_on, (f.created_at at time zone 'America/Sao_Paulo')::date) + s.setup_block_days + 1 as block_on
    from public.store_fees f cross join public.platform_settings s
    where s.singleton and f.store_id = v_store and f.kind = 'setup' and f.status = 'open'
  ) x
  where x.block_on - v_today between 1 and 5
    and not exists (select 1 from public.store_controls c where c.store_id = v_store and c.unblocked_until >= x.block_on)
  order by x.block_on
  limit 1;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Grants.
revoke all on function private.issue_payment_link(uuid, text) from public;
revoke all on function private.payment_link_sale(text) from public;
revoke all on function private.bundle_quote(uuid, integer[]) from public;
revoke all on function private.settle_installment_bundle(uuid, bigint, timestamptz) from public;
revoke all on function private.apply_payout_batch_status(uuid) from public;
revoke all on function private.notice_payout_completed() from public;
revoke all on function private.agreement_offer_quote(uuid) from public;

revoke all on function public.pay_link_view(text) from public;
revoke all on function public.pay_link_installment_pix_target(text, integer) from public;
revoke all on function public.pay_link_agreement_pix_target(text, integer) from public;
revoke all on function public.pay_link_bundle(text, integer[]) from public;
revoke all on function public.customer_installment_bundle(text, uuid, integer[]) from public;
revoke all on function public.customer_agreement_offers(text) from public;
revoke all on function public.customer_request_agreement_offer(text, uuid, integer) from public;
grant execute on function public.pay_link_view(text) to anon, authenticated;
grant execute on function public.pay_link_installment_pix_target(text, integer) to anon, authenticated;
grant execute on function public.pay_link_agreement_pix_target(text, integer) to anon, authenticated;
grant execute on function public.pay_link_bundle(text, integer[]) to anon, authenticated;
grant execute on function public.customer_installment_bundle(text, uuid, integer[]) to anon, authenticated;
grant execute on function public.customer_agreement_offers(text) to anon, authenticated;
grant execute on function public.customer_request_agreement_offer(text, uuid, integer) to anon, authenticated;

revoke all on function public.schedule_overdue_reminders(boolean) from public, anon, authenticated;
revoke all on function public.claim_due_notification_jobs(text[], integer, boolean) from public, anon, authenticated;
revoke all on function public.attach_installment_bundle_charge(uuid, integer[], text, text, timestamptz, bigint) from public, anon, authenticated;
revoke all on function public.record_provider_payment(text, text, text, bigint, timestamptz) from public, anon, authenticated;
revoke all on function public.claim_store_payouts(integer) from public, anon, authenticated;
revoke all on function public.claim_store_payout_batches(integer) from public, anon, authenticated;
revoke all on function public.finish_store_payout_batch(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.record_payout_event(text, text, text, boolean, text) from public, anon, authenticated;
revoke all on function public.claim_payout_notices(integer) from public, anon, authenticated;
revoke all on function public.claim_promise_reminders(integer, boolean) from public, anon, authenticated;
revoke all on function public.close_due_promises() from public, anon, authenticated;
revoke all on function public.claim_store_fee_warnings() from public, anon, authenticated;
grant execute on function public.schedule_overdue_reminders(boolean) to service_role;
grant execute on function public.claim_due_notification_jobs(text[], integer, boolean) to service_role;
grant execute on function public.attach_installment_bundle_charge(uuid, integer[], text, text, timestamptz, bigint) to service_role;
grant execute on function public.record_provider_payment(text, text, text, bigint, timestamptz) to service_role;
grant execute on function public.claim_store_payouts(integer) to service_role;
grant execute on function public.claim_store_payout_batches(integer) to service_role;
grant execute on function public.finish_store_payout_batch(uuid, text, text, text) to service_role;
grant execute on function public.record_payout_event(text, text, text, boolean, text) to service_role;
grant execute on function public.claim_payout_notices(integer) to service_role;
grant execute on function public.claim_promise_reminders(integer, boolean) to service_role;
grant execute on function public.close_due_promises() to service_role;
grant execute on function public.claim_store_fee_warnings() to service_role;

revoke all on function public.set_payout_batching(boolean, bigint) from public, anon;
revoke all on function public.set_agreement_offer_rules(boolean, integer, bigint, integer, integer) from public, anon;
revoke all on function public.retry_store_payout(uuid) from public, anon;
revoke all on function public.withdraw_agreement_proposal(uuid, text) from public, anon;
revoke all on function public.collection_queue_today() from public, anon;
revoke all on function public.store_fee_block_warning() from public, anon;
grant execute on function public.set_payout_batching(boolean, bigint) to authenticated;
grant execute on function public.set_agreement_offer_rules(boolean, integer, bigint, integer, integer) to authenticated;
grant execute on function public.retry_store_payout(uuid) to authenticated;
grant execute on function public.withdraw_agreement_proposal(uuid, text) to authenticated;
grant execute on function public.collection_queue_today() to authenticated;
grant execute on function public.store_fee_block_warning() to authenticated;
