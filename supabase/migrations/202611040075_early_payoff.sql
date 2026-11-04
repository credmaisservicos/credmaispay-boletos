-- Early payoff (quitacao antecipada) by Pix in the customer app.
-- Consumer law (CDC art. 52 par. 2): paying early reduces interest and add-ons proportionally. Policy here:
-- * an installment due after today is paid by its principal only (its whole add-on is removed);
-- * an installment due today or earlier keeps its amount, plus late charges when overdue.
-- The principal of each installment is the same share the store payout uses (private.installment_principal_range),
-- so the store still receives exactly its principal and CredMaisPay gives up only its add-on.
-- The charge is created by the server at CredMaisPay Bank and attached with the service role; the bank webhook
-- (record_provider_payment) settles every covered installment through private.settle_installment.

-- 1. Payoff breakdown of a sale on a given day (open installments outside agreements).
create function private.sale_payoff_items(p_sale_id uuid, p_on date)
returns table (
  installment_id uuid, installment_number integer, due_on date, amount_cents bigint,
  late_charges_cents bigint, discount_cents bigint, pay_cents bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select x.id, x.installment_number, x.due_on, x.amount_cents, x.late, x.discount, x.amount_cents + x.late - x.discount
  from (
    select i.id, i.installment_number, i.due_on, i.amount_cents,
           case when i.due_on < p_on then private.late_charges_cents(i.amount_cents, i.due_on, p_on) else 0 end as late,
           -- Floor-based principal share: the add-on removed is rounded up, in the customer's favor.
           case when i.due_on > p_on then greatest(i.amount_cents - (r.upto_cents - r.before_cents), 0) else 0 end as discount
    from public.installments i
    cross join lateral private.installment_principal_range(i.id) r
    where i.sale_id = p_sale_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null
  ) x
  order by x.installment_number;
$$;
revoke all on function private.sale_payoff_items(uuid, date) from public;

-- 2. Payoff charges. Operators read; nobody writes from the client (server attach + webhook only).
create table public.sale_payoffs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null,
  status text not null default 'open' check (status in ('open', 'replaced', 'paid')),
  original_cents bigint not null check (original_cents > 0),
  discount_cents bigint not null check (discount_cents >= 0 and discount_cents < original_cents),
  amount_cents bigint not null check (amount_cents > 0),
  installment_ids uuid[] not null check (cardinality(installment_ids) between 1 and 48),
  items jsonb not null,
  charge_id text not null unique check (length(charge_id) <= 120),
  pix_copy_paste text not null check (length(pix_copy_paste) <= 1000),
  charge_expires_at timestamptz not null,
  paid_at timestamptz,
  paid_amount_cents bigint,
  created_at timestamptz not null default now(),
  constraint sale_payoffs_sale_same_store foreign key (sale_id, store_id) references public.sales(id, store_id),
  constraint sale_payoffs_amount check (amount_cents = original_cents - discount_cents)
);
create index sale_payoffs_sale_idx on public.sale_payoffs (sale_id, created_at desc);
create unique index sale_payoffs_one_open on public.sale_payoffs (sale_id) where status = 'open';
alter table public.sale_payoffs enable row level security;
revoke all on public.sale_payoffs from anon, authenticated;
grant select on public.sale_payoffs to authenticated;
create policy sale_payoffs_operator_read on public.sale_payoffs for select to authenticated
  using ((select private.is_operator()));

-- 3. What the customer sees (session token checked here): breakdown, totals, payer data for the charge and the
-- active Pix when it still matches today's amount. Null when the sale is not theirs, not active, has an active
-- agreement or nothing open.
create function public.customer_sale_payoff(p_token text, p_sale_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_sale record;
  v_items jsonb;
  v_original bigint;
  v_discount bigint;
  v_charge public.sale_payoffs;
  v_last_charge text;
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  select s.id, a.protocol, c.full_name, c.cpf, c.email into v_sale
  from public.sales s
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  where s.id = p_sale_id and c.cpf = v_cpf and s.status = 'active'
    and not exists (select 1 from public.agreements g where g.sale_id = s.id and g.status = 'active');
  if not found then return null; end if;
  select jsonb_agg(to_jsonb(p) order by p.installment_number), sum(p.amount_cents + p.late_charges_cents), sum(p.discount_cents)
  into v_items, v_original, v_discount
  from private.sale_payoff_items(v_sale.id, v_today) p;
  if v_items is null then return null; end if;
  select * into v_charge from public.sale_payoffs
  where sale_id = v_sale.id and status = 'open' and amount_cents = v_original - v_discount and charge_expires_at > now();
  select charge_id into v_last_charge from public.sale_payoffs where sale_id = v_sale.id order by created_at desc limit 1;
  return jsonb_build_object(
    'sale_id', v_sale.id, 'protocol', v_sale.protocol, 'payer_name', v_sale.full_name, 'payer_cpf', v_sale.cpf, 'payer_email', v_sale.email,
    'original_cents', v_original, 'discount_cents', v_discount, 'amount_cents', v_original - v_discount, 'items', v_items,
    'last_charge_id', v_last_charge, 'pix_copy_paste', v_charge.pix_copy_paste, 'pix_expires_at', v_charge.charge_expires_at);
end;
$$;

-- 4. Attaches the payoff Pix (server only). The breakdown is recomputed here, so the amount cannot be chosen by
-- the caller; an older open payoff of the sale is marked replaced. The same charge twice is a no-op.
create function public.attach_sale_payoff_charge(p_sale_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz, p_amount_cents bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_items jsonb;
  v_ids uuid[];
  v_original bigint;
  v_discount bigint;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active'
    or exists (select 1 from public.agreements g where g.sale_id = v_sale.id and g.status = 'active') then
    raise exception 'sale is not payable' using errcode = '22023';
  end if;
  if exists (select 1 from public.sale_payoffs where charge_id = p_charge_id and sale_id = v_sale.id and status = 'open') then return; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  select jsonb_agg(to_jsonb(p) order by p.installment_number), array_agg(p.installment_id order by p.installment_number),
         sum(p.amount_cents + p.late_charges_cents), sum(p.discount_cents)
  into v_items, v_ids, v_original, v_discount
  from private.sale_payoff_items(v_sale.id, v_today) p;
  if v_items is null then raise exception 'nothing to pay' using errcode = '22023'; end if;
  if p_amount_cents is distinct from v_original - v_discount then raise exception 'payoff amount changed' using errcode = '22023'; end if;
  update public.sale_payoffs set status = 'replaced' where sale_id = v_sale.id and status = 'open';
  insert into public.sale_payoffs (store_id, sale_id, original_cents, discount_cents, amount_cents, installment_ids, items, charge_id, pix_copy_paste, charge_expires_at)
  values (v_sale.store_id, v_sale.id, v_original, v_discount, p_amount_cents, v_ids, v_items, p_charge_id, p_copy_paste, p_expires_at);
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'payoff.pix_created',
    jsonb_build_object('sale_id', v_sale.id, 'amount_cents', p_amount_cents, 'discount_cents', v_discount, 'installments', cardinality(v_ids), 'expires_at', p_expires_at));
end;
$$;

-- 5. Settles a paid payoff (called by record_provider_payment with the payoff locked). Each covered installment
-- goes through settle_installment (store payout = its principal share) and keeps the amount actually paid.
-- Refuses when the amount is short or the open installments differ from the ones the charge covered.
create function private.settle_sale_payoff(p_payoff_id uuid, p_amount_cents bigint, p_paid_at timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payoff public.sale_payoffs;
  v_sale public.sales;
  v_item jsonb;
begin
  select * into v_payoff from public.sale_payoffs where id = p_payoff_id for update;
  if v_payoff.status = 'paid' then return 'already_paid'; end if;
  select * into v_sale from public.sales where id = v_payoff.sale_id for update;
  if p_amount_cents < v_payoff.amount_cents then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
      jsonb_build_object('payoff_id', v_payoff.id, 'expected_cents', v_payoff.amount_cents, 'received_cents', p_amount_cents));
    return 'amount_below_payoff';
  end if;
  perform 1 from public.installments where sale_id = v_sale.id order by installment_number for update;
  if v_sale.status <> 'active'
    or (select array_agg(id order by installment_number) from public.installments
        where sale_id = v_sale.id and status not in ('paid', 'cancelled') and agreement_id is null) is distinct from v_payoff.installment_ids then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, null, 'payment.needs_review',
      jsonb_build_object('payoff_id', v_payoff.id, 'charge_id', v_payoff.charge_id, 'outcome', 'payoff_installments_changed', 'received_cents', p_amount_cents));
    return 'payoff_installments_changed';
  end if;
  for v_item in select value from jsonb_array_elements(v_payoff.items) loop
    perform private.settle_installment((v_item->>'installment_id')::uuid, p_paid_at, 'installment.paid', null,
      jsonb_build_object('method', 'bank', 'payoff_id', v_payoff.id, 'discount_cents', (v_item->>'discount_cents')::bigint));
    update public.installments
    set paid_amount_cents = nullif((v_item->>'pay_cents')::bigint, 0), late_charges_cents = (v_item->>'late_charges_cents')::bigint
    where id = (v_item->>'installment_id')::uuid;
  end loop;
  update public.sale_payoffs set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_amount_cents = p_amount_cents where id = v_payoff.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'payoff.paid',
    jsonb_build_object('payoff_id', v_payoff.id, 'sale_id', v_sale.id, 'amount_cents', v_payoff.amount_cents, 'discount_cents', v_payoff.discount_cents,
      'received_cents', p_amount_cents, 'installments', cardinality(v_payoff.installment_ids)));
  return 'payoff_paid';
end;
$$;
revoke all on function private.settle_sale_payoff(uuid, bigint, timestamptz) from public;

-- 6. Bank webhook: same body as 202611040068 plus the payoff branch (charge not found among the others).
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
  v_application_id uuid;
  v_outcome text;
begin
  if p_provider is null or p_event_id is null or p_charge_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;

  insert into public.provider_webhook_events (provider, event_id)
  values (p_provider, p_event_id)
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
            v_outcome := 'unknown_charge';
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

revoke all on function public.record_provider_payment(text, text, text, bigint, timestamptz) from public, anon, authenticated;
revoke all on function public.customer_sale_payoff(text, uuid) from public;
revoke all on function public.attach_sale_payoff_charge(uuid, text, text, timestamptz, bigint) from public, anon, authenticated;
grant execute on function public.record_provider_payment(text, text, text, bigint, timestamptz) to service_role;
grant execute on function public.customer_sale_payoff(text, uuid) to anon, authenticated;
grant execute on function public.attach_sale_payoff_charge(uuid, text, text, timestamptz, bigint) to service_role;
