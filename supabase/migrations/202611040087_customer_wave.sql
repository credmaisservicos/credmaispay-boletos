-- Customer app wave: richer overview (late charge rates, applied rate, entry payment date, agreement dates and
-- updated amounts, request purchase), paid amounts in the portal, Pix for agreement installments (app) and for
-- installments from the portal link. Charges are created by the server and attached with the service role only.

-- 1. Overview of the signed-in customer. Same body as 202611010038 plus: late_fee_bps and late_interest_monthly_bps
--    (top level), addon_rate_bps and entry_paid_at (purchase), created_at, paid_amount_cents and updated_cents
--    (agreement), sale_id (requests). VOLATILE (the session check updates last_seen_at).
create or replace function public.customer_overview(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_result jsonb;
begin
  if v_cpf is null then return null; end if;
  select jsonb_build_object(
    'cpf', v_cpf,
    'name', (select c.full_name from public.customers c where c.cpf = v_cpf order by c.updated_at desc limit 1),
    'today', v_today,
    'late_fee_bps', (select late_fee_bps from public.platform_settings where singleton),
    'late_interest_monthly_bps', (select late_interest_monthly_bps from public.platform_settings where singleton),
    'support', (select jsonb_build_object('phone', nullif(support_phone, ''), 'email', nullif(support_email, ''), 'legal_name', nullif(beneficiary_legal_name, '')) from public.platform_settings where singleton),
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sale_id', s.id, 'protocol', a.protocol, 'product', coalesce(nullif(a.sale_description, ''), 'Compra no crediário'),
        'store', st.name, 'store_phone', st.phone, 'created_at', s.created_at, 'status', s.status,
        'sale_amount_cents', s.sale_amount_cents, 'entry_cents', s.entry_cents, 'entry_status', s.entry_status, 'entry_paid_at', s.entry_paid_at,
        'entry_pix', case when s.entry_status = 'pending' and s.entry_charge_expires_at > now() then s.entry_pix_copy_paste end,
        'installment_count', s.installment_count, 'frequency', s.payment_frequency, 'addon_rate_bps', s.addon_rate_bps, 'total_installments_cents', s.total_installments_cents,
        'contract', (select jsonb_build_object('status', sc.status, 'accepted_at', sc.accepted_at, 'sha256', sc.body_sha256, 'body', sc.body) from public.sale_contracts sc where sc.sale_id = s.id and sc.status <> 'cancelled'),
        'installments', coalesce((select jsonb_agg(jsonb_build_object(
          'number', i.installment_number, 'due_on', i.due_on, 'amount_cents', i.amount_cents, 'status', i.status, 'paid_at', i.paid_at,
          'paid_amount_cents', i.paid_amount_cents, 'renegotiated', i.agreement_id is not null,
          'boleto_url', case when i.status not in ('paid', 'cancelled') then i.boleto_url end, 'digitable_line', case when i.status not in ('paid', 'cancelled') then i.digitable_line end,
          'updated_cents', case when i.status not in ('paid', 'cancelled') and i.due_on < v_today then i.amount_cents + private.late_charges_cents(i.amount_cents, i.due_on, v_today) end
        ) order by i.installment_number) from public.installments i where i.sale_id = s.id), '[]'::jsonb),
        'agreement', (select jsonb_build_object('total_cents', ag.total_cents, 'status', ag.status, 'created_at', ag.created_at, 'installments', coalesce((select jsonb_agg(jsonb_build_object(
            'number', ai.number, 'is_entry', ai.is_entry, 'due_on', ai.due_on, 'amount_cents', ai.amount_cents, 'status', ai.status, 'paid_at', ai.paid_at,
            'paid_amount_cents', ai.paid_amount_cents,
            'boleto_url', case when ai.status = 'open' then ai.boleto_url end, 'digitable_line', case when ai.status = 'open' then ai.digitable_line end,
            'updated_cents', case when ai.status = 'open' and ai.due_on < v_today then ai.amount_cents + private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) end
          ) order by ai.number) from public.agreement_installments ai where ai.agreement_id = ag.id), '[]'::jsonb))
          from public.agreements ag where ag.sale_id = s.id and ag.status <> 'cancelled' order by ag.created_at desc limit 1)
      ) order by s.created_at desc)
      from public.customers c
      join public.applications a on a.customer_id = c.id
      join public.sales s on s.application_id = a.id
      join public.stores st on st.id = s.store_id
      where c.cpf = v_cpf), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'message', r.message, 'status', r.status, 'response', r.response, 'created_at', r.created_at, 'responded_at', r.responded_at, 'sale_id', r.sale_id, 'protocol', (select a.protocol from public.sales s join public.applications a on a.id = s.application_id where s.id = r.sale_id)) order by r.created_at desc) from public.customer_requests r where r.cpf = v_cpf), '[]'::jsonb)
  ) into v_result;
  return v_result;
end; $$;

-- 2. Portal by link: same body as 202611010022 plus paid_amount_cents (the total paid shows what was received).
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
        'paid_amount_cents', i.paid_amount_cents,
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
          'paid_amount_cents', ai.paid_amount_cents,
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

-- 3. Pix for agreement installments (asked by the customer in the app).
alter table public.agreement_installments
  add column pix_charge_id text unique check (length(pix_charge_id) <= 120),
  add column pix_copy_paste text check (length(pix_copy_paste) <= 1000),
  add column pix_expires_at timestamptz;

-- One open agreement installment of the customer's own purchase (session token checked), active agreement,
-- with the amount the app shows (late charges when overdue).
create function public.customer_agreement_pix_target(p_token text, p_sale_id uuid, p_number integer)
returns table (
  agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  return query
    select ai.id,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and ai.number = p_number and c.cpf = v_cpf
      and ag.status = 'active' and ai.status = 'open';
end;
$$;

-- Attaches the Pix charge to the agreement installment (server only). An active Pix is kept (double taps reuse it).
create function public.attach_agreement_installment_charge(p_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz, p_amount_cents bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.agreement_installments;
  v_agreement public.agreements;
  v_application_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_item from public.agreement_installments where id = p_id for update;
  if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id;
  if v_item.status <> 'open' or v_agreement.status <> 'active' then raise exception 'agreement installment is not payable' using errcode = '22023'; end if;
  if v_item.pix_copy_paste is not null and v_item.pix_expires_at > now() then raise exception 'a pix charge is still active' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' or p_amount_cents < v_item.amount_cents then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.agreement_installments set pix_charge_id = p_charge_id, pix_copy_paste = p_copy_paste, pix_expires_at = p_expires_at where id = v_item.id;
  select application_id into v_application_id from public.sales where id = v_agreement.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_item.store_id, v_application_id, null, 'agreement.installment_pix_created',
    jsonb_build_object('agreement_id', v_agreement.id, 'installment_number', v_item.number, 'amount_cents', p_amount_cents, 'expires_at', p_expires_at));
end;
$$;

-- Settles an agreement installment paid by its Pix (called by record_provider_payment). Null when the charge is not
-- an agreement Pix. Same settlement as mark_agreement_installment_paid (store share, agreement completion, audit),
-- with the outcomes the reconciliation already knows for problems.
create function private.settle_agreement_installment_pix(p_charge_id text, p_amount_cents bigint, p_paid_at timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.agreement_installments;
  v_agreement public.agreements;
  v_application_id uuid;
  v_before bigint;
  v_share bigint;
begin
  select * into v_item from public.agreement_installments where pix_charge_id = p_charge_id for update;
  if not found then return null; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id for update;
  select application_id into v_application_id from public.sales where id = v_agreement.sale_id;
  if v_item.status = 'paid' then return 'already_paid'; end if;
  if v_item.status <> 'open' or v_agreement.status <> 'active' then return 'installment_cancelled'; end if;
  if p_amount_cents < v_item.amount_cents then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_item.store_id, v_application_id, null, 'payment.amount_mismatch',
      jsonb_build_object('agreement_installment_id', v_item.id, 'expected_cents', v_item.amount_cents, 'received_cents', p_amount_cents));
    return 'amount_below_installment';
  end if;
  update public.agreement_installments
  set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_amount_cents = p_amount_cents, late_charges_cents = p_amount_cents - v_item.amount_cents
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
  values (v_agreement.store_id, v_application_id, null, 'agreement.installment_paid',
    jsonb_build_object('agreement_id', v_agreement.id, 'installment_number', v_item.number, 'received_cents', p_amount_cents,
      'payout_cents', v_share, 'method', 'bank'));
  return 'agreement_installment_paid';
end;
$$;

-- 4. Bank webhook. Exact body of 202611040084 (event row keeps the charge and the amount) with one change: a charge
--    unknown to every other branch is tried as an agreement Pix before being reported as unknown_charge.
--    The columns below come from 202611040084; "if not exists" keeps this migration valid on its own.
alter table public.provider_webhook_events add column if not exists charge_id text check (length(charge_id) <= 120);
alter table public.provider_webhook_events add column if not exists amount_cents bigint check (amount_cents is null or amount_cents > 0);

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
            -- Only change from 202611040084: agreement installment Pix (null when the charge is not one).
            v_outcome := coalesce(private.settle_agreement_installment_pix(p_charge_id, p_amount_cents, p_paid_at), 'unknown_charge');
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

-- 5. Pix for an installment from the portal link (no session: the secret link is the credential). Same rules and
--    amount as customer_installment_pix_target; read only (the portal view already counts the visit).
create function public.portal_installment_pix_target(p_token text, p_number integer)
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
  v_sale_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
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

revoke all on function public.record_provider_payment(text, text, text, bigint, timestamptz) from public, anon, authenticated;
revoke all on function public.customer_agreement_pix_target(text, uuid, integer) from public;
revoke all on function public.attach_agreement_installment_charge(uuid, text, text, timestamptz, bigint) from public, anon, authenticated;
revoke all on function private.settle_agreement_installment_pix(text, bigint, timestamptz) from public;
revoke all on function public.portal_installment_pix_target(text, integer) from public;
grant execute on function public.record_provider_payment(text, text, text, bigint, timestamptz) to service_role;
grant execute on function public.customer_agreement_pix_target(text, uuid, integer) to anon, authenticated;
grant execute on function public.attach_agreement_installment_charge(uuid, text, text, timestamptz, bigint) to service_role;
grant execute on function public.portal_installment_pix_target(text, integer) to anon, authenticated;
