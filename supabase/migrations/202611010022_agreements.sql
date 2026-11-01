-- Debt renegotiation (acordo). Decided by a person (operator only).
-- * The selected open installments are closed (status 'cancelled' + agreement_id) and replaced by
--   the agreement installments (optional entry first, then equal parts).
-- * Debt = selected amounts + late charges up to today, minus an optional discount on the late
--   charges only. The store keeps exactly the net share it would get from those installments
--   (principal − commission, same cumulative rounding); that share is paid out proportionally as the
--   agreement installments are paid. Discounts and late charges only affect CredMaisPay's part.

alter table public.installments add column agreement_id uuid;

create table public.agreements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null,
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  original_cents bigint not null check (original_cents > 0),
  late_charges_cents bigint not null check (late_charges_cents >= 0),
  discount_cents bigint not null check (discount_cents >= 0 and discount_cents <= late_charges_cents),
  total_cents bigint not null check (total_cents > 0),
  entry_cents bigint not null default 0 check (entry_cents >= 0 and entry_cents < total_cents),
  installment_count integer not null check (installment_count between 1 and 48),
  store_share_cents bigint not null check (store_share_cents >= 0),
  note text check (length(note) <= 300),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  constraint agreements_sale_same_store foreign key (sale_id, store_id) references public.sales(id, store_id)
);
alter table public.installments add constraint installments_agreement_fkey foreign key (agreement_id) references public.agreements(id);

create table public.agreement_items (
  agreement_id uuid not null references public.agreements(id),
  installment_id uuid not null references public.installments(id),
  previous_status text not null,
  amount_cents bigint not null,
  late_charges_cents bigint not null,
  store_share_cents bigint not null,
  primary key (agreement_id, installment_id)
);

create table public.agreement_installments (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null references public.agreements(id),
  store_id uuid not null references public.stores(id),
  number integer not null check (number >= 1),
  is_entry boolean not null default false,
  due_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  paid_at timestamptz,
  paid_amount_cents bigint,
  late_charges_cents bigint not null default 0 check (late_charges_cents >= 0),
  boleto_url text check (boleto_url is null or boleto_url ~ '^https://'),
  digitable_line text check (length(digitable_line) <= 120),
  unique (agreement_id, number)
);
create index agreement_installments_open on public.agreement_installments (store_id, due_on) where status = 'open';

alter table public.agreements enable row level security;
alter table public.agreement_items enable row level security;
alter table public.agreement_installments enable row level security;
revoke all on public.agreements, public.agreement_items, public.agreement_installments from anon, authenticated;
grant select on public.agreements, public.agreement_items, public.agreement_installments to authenticated;
create policy agreements_read on public.agreements for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));
create policy agreement_items_read on public.agreement_items for select to authenticated
  using (exists (select 1 from public.agreements a where a.id = agreement_id and ((select private.is_operator()) or a.store_id = (select private.current_store_id()))));
create policy agreement_installments_read on public.agreement_installments for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Payouts may come from an agreement installment.
alter table public.store_payouts add column agreement_installment_id uuid references public.agreement_installments(id);
alter table public.store_payouts drop constraint store_payouts_source_check;
alter table public.store_payouts add constraint store_payouts_source_check check (source in ('installment', 'entry', 'agreement'));
alter table public.store_payouts drop constraint store_payouts_source_shape;
alter table public.store_payouts add constraint store_payouts_source_shape check (
  ((source = 'installment') = (installment_id is not null)) and ((source = 'agreement') = (agreement_installment_id is not null)));
create unique index store_payouts_agreement_installment_once on public.store_payouts (agreement_installment_id) where agreement_installment_id is not null;

create function public.create_agreement(
  p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint,
  p_installment_count integer, p_first_due_on date, p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_item record;
  v_original bigint := 0;
  v_late bigint := 0;
  v_share bigint := 0;
  v_discount bigint;
  v_total bigint;
  v_rest bigint;
  v_part bigint;
  v_remainder bigint;
  v_agreement uuid;
  v_offset integer;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_installment_ids is null or cardinality(p_installment_ids) = 0 or p_discount_bps is null or p_discount_bps not between 0 and 10000
    or p_entry_cents is null or p_entry_cents < 0 or p_installment_count is null or p_installment_count not between 1 and 48
    or p_first_due_on is null or p_first_due_on < v_today or p_first_due_on > v_today + 90 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid agreement terms' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' then raise exception 'sale not active' using errcode = '22023'; end if;
  if exists (select 1 from public.agreements where sale_id = v_sale.id and status = 'active') then
    raise exception 'sale already has an active agreement' using errcode = '22023';
  end if;
  if (select count(*) from public.installments where id = any(p_installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled'))
    <> cardinality(p_installment_ids) then
    raise exception 'installments must be open and belong to the sale' using errcode = '22023';
  end if;

  insert into public.agreements (store_id, sale_id, original_cents, late_charges_cents, discount_cents, total_cents, entry_cents, installment_count, store_share_cents, note, created_by)
  values (v_sale.store_id, v_sale.id, 1, 0, 0, 1, 0, p_installment_count, 0, nullif(trim(p_note), ''), (select auth.uid()))
  returning id into v_agreement;

  for v_item in
    select i.id, i.status, i.amount_cents, i.due_on, r.before_cents, r.upto_cents
    from public.installments i cross join lateral private.installment_principal_range(i.id) r
    where i.id = any(p_installment_ids) order by i.installment_number
    for update of i
  loop
    insert into public.agreement_items (agreement_id, installment_id, previous_status, amount_cents, late_charges_cents, store_share_cents)
    values (v_agreement, v_item.id, v_item.status, v_item.amount_cents,
      private.late_charges_cents(v_item.amount_cents, v_item.due_on, v_today),
      private.net_payout_cents(v_sale.id, v_sale.entry_cents + v_item.before_cents, v_sale.entry_cents + v_item.upto_cents));
    update public.installments set status = 'cancelled', agreement_id = v_agreement where id = v_item.id;
    update public.notification_jobs set status = 'cancelled', updated_at = now() where installment_id = v_item.id and status = 'scheduled';
  end loop;
  select sum(amount_cents), sum(late_charges_cents), sum(store_share_cents) into v_original, v_late, v_share
  from public.agreement_items where agreement_id = v_agreement;

  v_discount := round(v_late::numeric * p_discount_bps / 10000)::bigint;
  v_total := v_original + v_late - v_discount;
  if p_entry_cents >= v_total then raise exception 'entry must be lower than the total' using errcode = '22023'; end if;
  update public.agreements set original_cents = v_original, late_charges_cents = v_late, discount_cents = v_discount,
    total_cents = v_total, entry_cents = p_entry_cents, store_share_cents = v_share
  where id = v_agreement;

  v_offset := 0;
  if p_entry_cents > 0 then
    insert into public.agreement_installments (agreement_id, store_id, number, is_entry, due_on, amount_cents)
    values (v_agreement, v_sale.store_id, 1, true, v_today, p_entry_cents);
    v_offset := 1;
  end if;
  v_rest := v_total - p_entry_cents;
  v_part := v_rest / p_installment_count;
  v_remainder := v_rest - v_part * p_installment_count;
  insert into public.agreement_installments (agreement_id, store_id, number, due_on, amount_cents)
  select v_agreement, v_sale.store_id, v_offset + n,
    (p_first_due_on + make_interval(months => n - 1))::date,
    v_part + case when n <= v_remainder then 1 else 0 end
  from generate_series(1, p_installment_count) as s(n);

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'agreement.created',
    jsonb_build_object('agreement_id', v_agreement, 'installments', cardinality(p_installment_ids), 'total_cents', v_total,
      'discount_cents', v_discount, 'store_share_cents', v_share));
  return v_agreement;
end;
$$;

-- Operator write-off of an agreement installment (amount received defaults to amount + late charges).
-- The store payout is its proportional part of the agreement's store share (cumulative rounding).
create function public.mark_agreement_installment_paid(p_id uuid, p_paid_on date, p_note text default null, p_received_cents bigint default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.agreement_installments;
  v_agreement public.agreements;
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_received bigint;
  v_before bigint;
  v_share bigint;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
  if v_item.status <> 'open' then raise exception 'agreement installment not open' using errcode = '22023'; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id for update;
  if v_agreement.status <> 'active' then raise exception 'agreement not active' using errcode = '22023'; end if;
  select * into v_sale from public.sales where id = v_agreement.sale_id;
  v_received := coalesce(p_received_cents, v_item.amount_cents + private.late_charges_cents(v_item.amount_cents, v_item.due_on, p_paid_on));
  if v_received < v_item.amount_cents or v_received > v_item.amount_cents * 3 then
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
$$;

create function public.register_agreement_boleto(p_id uuid, p_boleto_url text, p_digitable_line text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.agreement_installments;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://' or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto' using errcode = '22023';
  end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found or v_item.status <> 'open' then raise exception 'agreement installment not open' using errcode = '22023'; end if;
  update public.agreement_installments set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
end;
$$;

-- Cancel an agreement with no paid installment: the original installments come back as they were.
create function public.cancel_agreement(p_agreement_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agreement public.agreements;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(coalesce(trim(p_reason), '')) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_agreement from public.agreements where id = p_agreement_id for update;
  if not found or v_agreement.status <> 'active' then raise exception 'agreement not active' using errcode = '22023'; end if;
  if exists (select 1 from public.agreement_installments where agreement_id = v_agreement.id and status = 'paid') then
    raise exception 'agreement has paid installments' using errcode = '22023';
  end if;
  update public.agreement_installments set status = 'cancelled' where agreement_id = v_agreement.id and status = 'open';
  update public.installments i set status = it.previous_status, agreement_id = null
  from public.agreement_items it where it.agreement_id = v_agreement.id and it.installment_id = i.id;
  update public.agreements set status = 'cancelled', cancelled_at = now() where id = v_agreement.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  select v_agreement.store_id, s.application_id, (select auth.uid()), 'agreement.cancelled',
    jsonb_build_object('agreement_id', v_agreement.id, 'reason', trim(p_reason))
  from public.sales s where s.id = v_agreement.sale_id;
end;
$$;

-- A cancelled sale also closes its active agreement.
create function private.cancel_agreements_with_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.agreement_installments ai set status = 'cancelled'
    from public.agreements a where a.id = ai.agreement_id and a.sale_id = new.id and ai.status = 'open';
    update public.agreements set status = 'cancelled', cancelled_at = now() where sale_id = new.id and status = 'active';
  end if;
  return new;
end;
$$;
create trigger sales_cancel_agreements after update of status on public.sales
  for each row execute function private.cancel_agreements_with_sale();

revoke all on function public.create_agreement(uuid, uuid[], integer, bigint, integer, date, text) from public, anon;
grant execute on function public.create_agreement(uuid, uuid[], integer, bigint, integer, date, text) to authenticated;
revoke all on function public.mark_agreement_installment_paid(uuid, date, text, bigint) from public, anon;
grant execute on function public.mark_agreement_installment_paid(uuid, date, text, bigint) to authenticated;
revoke all on function public.register_agreement_boleto(uuid, text, text) from public, anon;
grant execute on function public.register_agreement_boleto(uuid, text, text) to authenticated;
revoke all on function public.cancel_agreement(uuid, text) from public, anon;
grant execute on function public.cancel_agreement(uuid, text) to authenticated;
revoke all on function private.cancel_agreements_with_sale() from public;

-- Reports, aging and the customer portal include agreement installments.
create or replace function public.financial_report(p_from date, p_to date)
returns table (
  month date, installments_received_cents bigint, late_charges_cents bigint, entries_received_cents bigint,
  payouts_generated_cents bigint, commission_cents bigint, fees_received_cents bigint, credmais_revenue_cents bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  return query
  with months as (
    select generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month')::date as month
  ), inst as (
    select date_trunc('month', i.paid_at at time zone 'America/Sao_Paulo')::date as month,
      sum(coalesce(i.paid_amount_cents, i.amount_cents)) as received, sum(i.late_charges_cents) as late
    from (
      select i.paid_at, i.paid_amount_cents, i.amount_cents, i.late_charges_cents from public.installments i where i.status = 'paid'
      union all
      select ai.paid_at, ai.paid_amount_cents, ai.amount_cents, ai.late_charges_cents from public.agreement_installments ai where ai.status = 'paid'
    ) i
    where i.paid_at is not null
      and (i.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  ), entries as (
    select date_trunc('month', s.entry_paid_at at time zone 'America/Sao_Paulo')::date as month, sum(s.entry_cents) as received
    from public.sales s
    where s.entry_status = 'paid' and s.entry_paid_at is not null
      and (s.entry_paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  ), payouts as (
    select date_trunc('month', p.created_at at time zone 'America/Sao_Paulo')::date as month,
      sum(p.amount_cents) as amount, sum(p.commission_cents) as commission
    from public.store_payouts p
    where (p.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  ), fees as (
    select date_trunc('month', f.paid_at at time zone 'America/Sao_Paulo')::date as month, sum(f.amount_cents) as received
    from public.store_fees f
    where f.status = 'paid' and f.paid_at is not null
      and (f.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  )
  select m.month,
    coalesce(inst.received, 0)::bigint, coalesce(inst.late, 0)::bigint, coalesce(entries.received, 0)::bigint,
    coalesce(payouts.amount, 0)::bigint, coalesce(payouts.commission, 0)::bigint, coalesce(fees.received, 0)::bigint,
    (coalesce(inst.received, 0) + coalesce(entries.received, 0) - coalesce(payouts.amount, 0) + coalesce(fees.received, 0))::bigint
  from months m
  left join inst on inst.month = m.month
  left join entries on entries.month = m.month
  left join payouts on payouts.month = m.month
  left join fees on fees.month = m.month
  order by m.month;
end;
$$;

create or replace function public.receivables_aging()
returns table (store_id uuid, store_name text, current_cents bigint, d1_30_cents bigint, d31_60_cents bigint, d61_90_cents bigint, d90_plus_cents bigint, overdue_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select st.id, st.name,
    coalesce(sum(i.amount_cents) filter (where i.due_on >= v_today), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 1 and 30), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 31 and 60), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 61 and 90), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on > 90), 0)::bigint,
    count(i.id) filter (where i.due_on < v_today)
  from public.stores st
  left join (
    select i.id, i.store_id, i.due_on, i.amount_cents from public.installments i
    where i.status not in ('paid', 'cancelled') and exists (select 1 from public.sales s where s.id = i.sale_id and s.status = 'active')
    union all
    select ai.id, ai.store_id, ai.due_on, ai.amount_cents from public.agreement_installments ai
    join public.agreements a on a.id = ai.agreement_id and a.status = 'active'
    where ai.status = 'open'
  ) i on i.store_id = st.id
  group by st.id, st.name
  order by st.name;
end;
$$;

create or replace function public.portal_view(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.customer_portal_links;
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_sale from public.sales where id = v_link.sale_id;
  update public.customer_portal_links set last_viewed_at = now(), view_count = view_count + 1 where id = v_link.id;

  select jsonb_build_object(
    'customer_first_name', split_part(c.full_name, ' ', 1),
    'protocol', a.protocol,
    'description', a.sale_description,
    'store_name', st.name,
    'store_phone', st.phone,
    'sale_status', v_sale.status,
    'sale_amount_cents', v_sale.sale_amount_cents,
    'entry_cents', v_sale.entry_cents,
    'entry_status', v_sale.entry_status,
    'entry_paid_at', v_sale.entry_paid_at,
    'entry_pix', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() then v_sale.entry_pix_copy_paste end,
    'entry_pix_expires_at', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() then v_sale.entry_charge_expires_at end,
    'installment_count', v_sale.installment_count,
    'payment_frequency', v_sale.payment_frequency,
    'late_fee_bps', s.late_fee_bps,
    'late_interest_monthly_bps', s.late_interest_monthly_bps,
    'beneficiary_legal_name', s.beneficiary_legal_name,
    'beneficiary_cnpj', s.beneficiary_cnpj,
    'support_phone', s.support_phone,
    'support_email', s.support_email,
    'today', v_today,
    'installments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'number', i.installment_number,
        'due_on', i.due_on,
        'amount_cents', i.amount_cents,
        'status', i.status,
        'paid_at', i.paid_at,
        'boleto_url', case when i.status not in ('paid', 'cancelled') then i.boleto_url end,
        'digitable_line', case when i.status not in ('paid', 'cancelled') then i.digitable_line end,
        'updated_cents', case when i.status not in ('paid', 'cancelled') and i.due_on < v_today
          then i.amount_cents + private.late_charges_cents(i.amount_cents, i.due_on, v_today) end
      ) order by i.installment_number)
      from public.installments i where i.sale_id = v_sale.id and i.agreement_id is null
    ), '[]'::jsonb),
    'agreement', (
      select jsonb_build_object('total_cents', a.total_cents, 'installment_count', (select count(*) from public.agreement_installments x where x.agreement_id = a.id),
        'installments', coalesce((select jsonb_agg(jsonb_build_object(
          'number', ai.number, 'is_entry', ai.is_entry, 'due_on', ai.due_on, 'amount_cents', ai.amount_cents, 'status', ai.status, 'paid_at', ai.paid_at,
          'boleto_url', case when ai.status = 'open' then ai.boleto_url end,
          'digitable_line', case when ai.status = 'open' then ai.digitable_line end,
          'updated_cents', case when ai.status = 'open' and ai.due_on < v_today then ai.amount_cents + private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) end
        ) order by ai.number) from public.agreement_installments ai where ai.agreement_id = a.id), '[]'::jsonb))
      from public.agreements a where a.sale_id = v_sale.id and a.status in ('active', 'completed')
      order by a.created_at desc limit 1
    )
  ) into v_result
  from public.applications a
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings s
  where a.id = v_sale.application_id and s.singleton;
  return v_result;
end;
$$;

-- The payout forecast includes what is still due from active agreements.
create or replace function public.store_expected_payout(p_store_id uuid default null)
returns table (expected_cents bigint, open_installments bigint, next_due_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_store uuid := coalesce(p_store_id, (select private.current_store_id()));
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.is_operator()) and v_store is distinct from (select private.current_store_id()) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  return query
  with open_items as (
    select i.sale_id, i.due_on, r.before_cents, r.upto_cents, s.entry_cents
    from public.installments i
    join public.sales s on s.id = i.sale_id
    cross join lateral private.installment_principal_range(i.id) r
    where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled')
  ), installment_share as (
    select coalesce(sum(private.net_payout_cents(o.sale_id, o.entry_cents + o.before_cents, o.entry_cents + o.upto_cents)), 0) as cents,
      count(*) as items, min(o.due_on) as next_due
    from open_items o
  ), entry_share as (
    select coalesce(sum(private.net_payout_cents(s.id, 0, s.entry_cents)), 0) as cents
    from public.sales s
    where s.store_id = v_store and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
  ), agreement_share as (
    select coalesce(sum(a.store_share_cents - coalesce((
      select sum(p.amount_cents) from public.store_payouts p
      join public.agreement_installments ai on ai.id = p.agreement_installment_id
      where ai.agreement_id = a.id), 0)), 0) as cents,
      (select count(*) from public.agreement_installments ai join public.agreements a2 on a2.id = ai.agreement_id
        where a2.store_id = v_store and a2.status = 'active' and ai.status = 'open') as items,
      (select min(ai.due_on) from public.agreement_installments ai join public.agreements a2 on a2.id = ai.agreement_id
        where a2.store_id = v_store and a2.status = 'active' and ai.status = 'open') as next_due
    from public.agreements a
    where a.store_id = v_store and a.status = 'active'
  )
  select (i.cents + e.cents + ag.cents)::bigint, (i.items + ag.items)::bigint, least(i.next_due, ag.next_due)
  from installment_share i cross join entry_share e cross join agreement_share ag;
end;
$$;
