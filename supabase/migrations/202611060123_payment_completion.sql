-- Immutable bank identities survive renewal. No refunds or external money movement are performed here.
create table public.bank_charge_history (
  charge_id text primary key check (length(charge_id) between 1 and 120),
  target_kind text not null check (target_kind in ('installment', 'agreement_installment', 'entry', 'fee', 'topup', 'payoff', 'bundle')),
  target_id uuid not null,
  store_id uuid not null references public.stores(id),
  amount_cents bigint not null check (amount_cents > 0),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index bank_charge_history_target on public.bank_charge_history(target_kind, target_id);
alter table public.bank_charge_history enable row level security;
revoke all on public.bank_charge_history from public, anon, authenticated, service_role;
grant select on public.bank_charge_history to authenticated;
create policy bank_charge_history_finance_read on public.bank_charge_history for select to authenticated
  using ((select private.operator_can('finance')));

create function private.immutable_bank_charge()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'bank charge history is immutable' using errcode = '22023'; end $$;
revoke all on function private.immutable_bank_charge() from public, anon, authenticated, service_role;
create trigger bank_charge_history_immutable before update or delete on public.bank_charge_history
  for each row execute function private.immutable_bank_charge();

create function private.remember_bank_charge(p_charge text, p_kind text, p_id uuid, p_store uuid, p_amount bigint, p_expires timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_inserted text;
begin
  if p_charge is null then return; end if;
  insert into public.bank_charge_history(charge_id, target_kind, target_id, store_id, amount_cents, expires_at)
  values(p_charge, p_kind, p_id, p_store, p_amount, p_expires) on conflict (charge_id) do nothing returning charge_id into v_inserted;
  if not exists (select 1 from public.bank_charge_history h where h.charge_id = p_charge
    and h.target_kind = p_kind and h.target_id = p_id and h.store_id = p_store) then
    raise exception 'bank charge belongs to another debt' using errcode = '22023';
  end if;
  if v_inserted is not null then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,null,'bank_charge.remembered',jsonb_build_object('charge_id',p_charge,'target_kind',p_kind,'target_id',p_id,'amount_cents',p_amount,'expires_at',p_expires));
  end if;
end $$;
revoke all on function private.remember_bank_charge(text,text,uuid,uuid,bigint,timestamptz) from public, anon, authenticated, service_role;

-- Keep both sides of a replacement, including writes by legacy boleto/Pix actions.
create function private.track_bank_charge()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_row jsonb;
begin
  if tg_op = 'UPDATE' then
    v_row := to_jsonb(old);
    perform private.remember_bank_charge(v_row->>tg_argv[1], tg_argv[0], (v_row->>'id')::uuid,
      (v_row->>'store_id')::uuid, (v_row->>tg_argv[2])::bigint, (v_row->>tg_argv[3])::timestamptz);
  end if;
  v_row := to_jsonb(new);
  perform private.remember_bank_charge(v_row->>tg_argv[1], tg_argv[0], (v_row->>'id')::uuid,
    (v_row->>'store_id')::uuid, (v_row->>tg_argv[2])::bigint, (v_row->>tg_argv[3])::timestamptz);
  return new;
end $$;
revoke all on function private.track_bank_charge() from public, anon, authenticated, service_role;

create trigger installments_bank_history after insert or update of provider_charge_id on public.installments
  for each row execute function private.track_bank_charge('installment','provider_charge_id','amount_cents','pix_expires_at');
create trigger agreement_installments_bank_history after insert or update of pix_charge_id on public.agreement_installments
  for each row execute function private.track_bank_charge('agreement_installment','pix_charge_id','amount_cents','pix_expires_at');
create trigger sales_bank_history after insert or update of entry_charge_id on public.sales
  for each row execute function private.track_bank_charge('entry','entry_charge_id','entry_cents','entry_charge_expires_at');
create trigger store_fees_bank_history after insert or update of charge_id on public.store_fees
  for each row execute function private.track_bank_charge('fee','charge_id','amount_cents','charge_expires_at');
create trigger topups_bank_history after insert or update of charge_id on public.store_credit_topups
  for each row execute function private.track_bank_charge('topup','charge_id','amount_cents','charge_expires_at');
create trigger payoffs_bank_history after insert or update of charge_id on public.sale_payoffs
  for each row execute function private.track_bank_charge('payoff','charge_id','amount_cents','charge_expires_at');
create trigger bundles_bank_history after insert or update of charge_id on public.installment_bundles
  for each row execute function private.track_bank_charge('bundle','charge_id','amount_cents','charge_expires_at');

-- Recover the emitted amount from existing audit records when it included late charges.
insert into public.bank_charge_history(charge_id,target_kind,target_id,store_id,amount_cents,expires_at)
select i.provider_charge_id, 'installment', i.id, i.store_id,
  coalesce((select (a.details->>'amount_cents')::bigint from public.audit_events a
    where a.event_type = 'installment.pix_created' and a.details->>'installment_id' = i.id::text
      and (a.details->>'expires_at')::timestamptz = i.pix_expires_at order by a.created_at desc limit 1), i.amount_cents), i.pix_expires_at
from public.installments i where i.provider_charge_id is not null;
insert into public.bank_charge_history(charge_id,target_kind,target_id,store_id,amount_cents,expires_at)
select i.pix_charge_id, 'agreement_installment', i.id, i.store_id,
  coalesce((select (a.details->>'amount_cents')::bigint from public.audit_events a
    where a.event_type = 'agreement.installment_pix_created' and a.details->>'agreement_id' = i.agreement_id::text
      and (a.details->>'installment_number')::integer = i.number
      and (a.details->>'expires_at')::timestamptz = i.pix_expires_at order by a.created_at desc limit 1), i.amount_cents), i.pix_expires_at
from public.agreement_installments i where i.pix_charge_id is not null;
insert into public.bank_charge_history(charge_id,target_kind,target_id,store_id,amount_cents,expires_at)
select entry_charge_id,'entry',id,store_id,entry_cents,entry_charge_expires_at from public.sales where entry_charge_id is not null
union all select charge_id,'fee',id,store_id,amount_cents,charge_expires_at from public.store_fees where charge_id is not null
union all select charge_id,'topup',id,store_id,amount_cents,charge_expires_at from public.store_credit_topups where charge_id is not null
union all select charge_id,'payoff',id,store_id,amount_cents,charge_expires_at from public.sale_payoffs
union all select charge_id,'bundle',id,store_id,amount_cents,charge_expires_at from public.installment_bundles;

-- Read/attach under the same debt lock. A concurrent creator returns the winning active Pix;
-- its own external ID is also remembered, so a late payment never loses its owner.
create function public.complete_installment_pix(p_kind text, p_id uuid, p_charge_id text default null,
  p_copy_paste text default null, p_expires_at timestamptz default null, p_amount_cents bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_item public.installments; v_agreement_item public.agreement_installments;
  v_store uuid; v_charge text; v_copy text; v_expiry timestamptz; v_amount bigint; v_payable boolean;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_kind = 'installment' then
    select * into v_item from public.installments where id = p_id for update;
    if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
    v_payable := v_item.status not in ('paid','cancelled') and v_item.agreement_id is null
      and exists (select 1 from public.sales s where s.id = v_item.sale_id and s.status = 'active')
      and not (v_item.provider_charge_id is not null and v_item.pix_copy_paste is null);
    v_store := v_item.store_id; v_charge := v_item.provider_charge_id; v_copy := v_item.pix_copy_paste;
    v_expiry := v_item.pix_expires_at; v_amount := v_item.amount_cents;
  elsif p_kind = 'agreement_installment' then
    select * into v_agreement_item from public.agreement_installments where id = p_id for update;
    if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
    v_payable := v_agreement_item.status = 'open' and exists (select 1 from public.agreements a
      join public.sales s on s.id = a.sale_id where a.id = v_agreement_item.agreement_id and a.status = 'active' and s.status = 'active');
    v_store := v_agreement_item.store_id; v_charge := v_agreement_item.pix_charge_id; v_copy := v_agreement_item.pix_copy_paste;
    v_expiry := v_agreement_item.pix_expires_at; v_amount := v_agreement_item.amount_cents;
  else raise exception 'invalid kind' using errcode = '22023'; end if;
  if p_charge_id is not null then
    if length(p_charge_id) not between 1 and 120 or length(coalesce(p_copy_paste,'')) not between 1 and 1000
      or p_expires_at is null or p_expires_at > now() + interval '4 days'
      or p_amount_cents is null or p_amount_cents < v_amount then
      raise exception 'invalid charge details' using errcode = '22023';
    end if;
    perform private.remember_bank_charge(p_charge_id,p_kind,p_id,v_store,p_amount_cents,p_expires_at);
  end if;
  -- Settlement/cancellation during the bank request must still preserve the externally created identity.
  if not v_payable then return jsonb_build_object('unavailable',true); end if;
  if v_copy is not null and v_expiry > now() then
    select h.amount_cents into v_amount from public.bank_charge_history h where h.charge_id = v_charge;
    return jsonb_build_object('copyPaste',v_copy,'expiresAt',v_expiry,'amountCents',v_amount);
  end if;
  if p_charge_id is null then return null; end if;
  if p_expires_at <= now() then return jsonb_build_object('unavailable',true); end if;
  if p_kind = 'installment' then
    perform public.attach_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  else
    perform public.attach_agreement_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  end if;
  return jsonb_build_object('copyPaste',p_copy_paste,'expiresAt',p_expires_at,'amountCents',p_amount_cents);
end $$;
revoke all on function public.complete_installment_pix(text,uuid,text,text,timestamptz,bigint) from public, anon, authenticated;
grant execute on function public.complete_installment_pix(text,uuid,text,text,timestamptz,bigint) to service_role;

-- The original bank timestamp is retained for an operator's later replay of the same signed event.
alter table public.provider_webhook_events add column provider_paid_at timestamptz;

create or replace function private.settle_agreement_installment_pix(p_charge_id text, p_amount_cents bigint, p_paid_at timestamptz)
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
  select * into v_item from public.agreement_installments where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'agreement_installment') for update;
  if not found then return null; end if;
  select * into v_agreement from public.agreements where id = v_item.agreement_id for update;
  select application_id into v_application_id from public.sales where id = v_agreement.sale_id;
  if v_item.status = 'paid' then return 'already_paid'; end if;
  if v_item.status <> 'open' or v_agreement.status <> 'active'
    or not exists (select 1 from public.sales s where s.id = v_agreement.sale_id and s.status = 'active') then return 'installment_cancelled'; end if;
  if p_amount_cents < v_item.amount_cents then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_item.store_id, v_application_id, null, 'payment.amount_mismatch',
      jsonb_build_object('agreement_installment_id', v_item.id, 'expected_cents', v_item.amount_cents, 'received_cents', p_amount_cents));
    return 'amount_below_installment';
  end if;
  update public.agreement_installments
  set status = 'paid', paid_method = 'bank', payment_version = payment_version + 1,
      paid_at = coalesce(p_paid_at, now()), paid_amount_cents = p_amount_cents, late_charges_cents = p_amount_cents - v_item.amount_cents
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
      'payout_cents', v_share, 'method', 'bank', 'charge_id', p_charge_id));
  return 'agreement_installment_paid';
end;
$$;

revoke all on function private.settle_agreement_installment_pix(text,bigint,timestamptz) from public, anon, authenticated, service_role;

create or replace function private.apply_bank_payment(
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
  v_installment public.installments;
  v_sale public.sales;
  v_fee public.store_fees;
  v_topup public.store_credit_topups;
  v_payoff_id uuid;
  v_bundle_id uuid;
  v_application_id uuid;
  v_outcome text;
  v_charge public.bank_charge_history;
begin
  if p_charge_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;

  select * into v_charge from public.bank_charge_history where charge_id = p_charge_id;
  if p_amount_cents < v_charge.amount_cents then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_charge.store_id,null,'payment.amount_mismatch',jsonb_build_object('charge_id',p_charge_id,'target_kind',v_charge.target_kind,
      'target_id',v_charge.target_id,'expected_cents',v_charge.amount_cents,'received_cents',p_amount_cents));
    return case v_charge.target_kind when 'entry' then 'amount_below_entry' when 'fee' then 'amount_below_fee'
      when 'topup' then 'amount_below_topup' when 'payoff' then 'amount_below_payoff' when 'bundle' then 'amount_below_bundle' else 'amount_below_installment' end;
  end if;

  select * into v_installment from public.installments where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'installment') for update;
  if found then
    select application_id into v_application_id from public.sales where id = v_installment.sale_id;
    if v_installment.status = 'paid' then
      v_outcome := 'already_paid';
    elsif v_installment.status = 'cancelled' or v_installment.agreement_id is not null
      or not exists (select 1 from public.sales s where s.id = v_installment.sale_id and s.status = 'active') then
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
    select * into v_sale from public.sales where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'entry') for update;
    if found then
      if v_sale.entry_status = 'paid' then
        v_outcome := 'already_paid';
      elsif v_sale.entry_status <> 'pending' or v_sale.status <> 'active' then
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
      select * into v_fee from public.store_fees where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'fee') for update;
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
        select * into v_topup from public.store_credit_topups where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'topup') for update;
        if not found then
          select id into v_payoff_id from public.sale_payoffs where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'payoff');
          if v_payoff_id is null then
            -- Existing bundle, payoff and agreement settlement logic is retained.
            select id into v_bundle_id from public.installment_bundles where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'bundle');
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

  return v_outcome;
end;
$$;

revoke all on function private.apply_bank_payment(text,bigint,timestamptz) from public, anon, authenticated, service_role;

create or replace function public.record_provider_payment(p_provider text,p_event_id text,p_charge_id text,p_amount_cents bigint,p_paid_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_outcome text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_provider is distinct from 'credmaispay_bank' or length(coalesce(p_event_id,'')) not between 1 and 200
    or length(coalesce(p_charge_id,'')) not between 1 and 120 or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;
  insert into public.provider_webhook_events(provider,event_id,charge_id,amount_cents,provider_paid_at)
  values(p_provider,p_event_id,p_charge_id,p_amount_cents,coalesce(p_paid_at,now()))
  on conflict(provider,event_id) do nothing returning id into v_id;
  if v_id is null then return 'duplicate'; end if;
  v_outcome := private.apply_bank_payment(p_charge_id,p_amount_cents,p_paid_at);
  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_id;
  return v_outcome;
end $$;
revoke all on function public.record_provider_payment(text,text,text,bigint,timestamptz) from public, anon, authenticated;
grant execute on function public.record_provider_payment(text,text,text,bigint,timestamptz) to service_role;

alter table public.reconciliation_reviews
  add column resolution_type text not null default 'legacy_review' check (resolution_type in ('legacy_review','reprocessed','linked','external_refund','external_credit','external_adjustment','verified_no_movement')),
  add column evidence text check (evidence is null or length(trim(evidence)) between 3 and 500),
  add column payment_outcome text;

-- A verified bank response is accepted only by the service role, for a short-lived approval
-- created through the operator's own session (including MFA and the current finance permission).
create table public.reconciliation_link_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.provider_webhook_events(id),
  actor_id uuid not null references auth.users(id),
  target_kind text not null check (target_kind in ('installment','agreement_installment','entry','fee','topup')),
  target_id uuid not null,
  target_snapshot jsonb not null,
  reason text not null check (length(trim(reason)) between 3 and 300),
  evidence text not null check (length(trim(evidence)) between 3 and 500),
  expires_at timestamptz not null default now() + interval '5 minutes',
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index reconciliation_link_requests_event on public.reconciliation_link_requests(event_id);
create index reconciliation_link_requests_actor on public.reconciliation_link_requests(actor_id);
alter table public.reconciliation_link_requests enable row level security;
revoke all on public.reconciliation_link_requests from public, anon, authenticated, service_role;
grant select on public.reconciliation_link_requests to authenticated;
create policy reconciliation_link_requests_actor_read on public.reconciliation_link_requests for select to authenticated
  using (actor_id = (select auth.uid()) and (select private.operator_can('finance')));

create function private.reconciliation_target(p_kind text,p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_amount bigint; v_state jsonb; v_label text; v_customer text; v_store_name text;
begin
  if p_kind = 'installment' then
    select i.store_id,i.amount_cents,jsonb_build_object('status',i.status,'amount',i.amount_cents,'charge',i.provider_charge_id,'agreement',i.agreement_id,'sale_status',s.status)
    into v_store,v_amount,v_state from public.installments i join public.sales s on s.id = i.sale_id
    where i.id = p_id and i.status not in ('paid','cancelled') and i.agreement_id is null and s.status = 'active' for update of i,s;
  elsif p_kind = 'agreement_installment' then
    select i.store_id,i.amount_cents,jsonb_build_object('status',i.status,'amount',i.amount_cents,'charge',i.pix_charge_id,'agreement_status',a.status,'sale_status',s.status)
    into v_store,v_amount,v_state from public.agreement_installments i join public.agreements a on a.id = i.agreement_id
      join public.sales s on s.id = a.sale_id where i.id = p_id and i.status = 'open' and a.status = 'active' and s.status = 'active' for update of i,a,s;
  elsif p_kind = 'entry' then
    select s.store_id,s.entry_cents,jsonb_build_object('status',s.status,'entry_status',s.entry_status,'amount',s.entry_cents,'charge',s.entry_charge_id)
    into v_store,v_amount,v_state from public.sales s where s.id = p_id and s.entry_status = 'pending' and s.status = 'active' for update;
  elsif p_kind = 'fee' then
    select f.store_id,f.amount_cents,jsonb_build_object('status',f.status,'amount',f.amount_cents,'charge',f.charge_id)
    into v_store,v_amount,v_state from public.store_fees f where f.id = p_id and f.status = 'open' for update;
  elsif p_kind = 'topup' then
    select t.store_id,t.amount_cents,jsonb_build_object('status',t.status,'amount',t.amount_cents,'charge',t.charge_id)
    into v_store,v_amount,v_state from public.store_credit_topups t where t.id = p_id and t.status = 'open' for update;
  end if;
  if v_store is null then raise exception 'target changed or not payable' using errcode = '22023'; end if;
  if p_kind = 'installment' then
    select 'Parcela ' || i.installment_number::text || ' · ' || a.protocol,c.full_name into v_label,v_customer
    from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id where i.id = p_id;
  elsif p_kind = 'agreement_installment' then
    select 'Acordo · parcela ' || i.number::text || ' · ' || a.protocol,c.full_name into v_label,v_customer
    from public.agreement_installments i join public.agreements ag on ag.id = i.agreement_id join public.sales s on s.id = ag.sale_id
      join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where i.id = p_id;
  elsif p_kind = 'entry' then
    select 'Entrada · ' || a.protocol,c.full_name into v_label,v_customer from public.sales s
      join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = p_id;
  elsif p_kind = 'fee' then
    select 'Mensalidade · ' || to_char(f.reference_month,'MM/YYYY') into v_label from public.store_fees f where f.id = p_id;
  else v_label := 'Recarga da loja'; end if;
  select s.name into v_store_name from public.stores s where s.id = v_store;
  return jsonb_build_object('store_id',v_store,'amount_cents',v_amount,'state',v_state,'reference',p_kind || ':' || p_id::text,
    'label',v_label,'customer_name',v_customer,'store_name',v_store_name);
end $$;
revoke all on function private.reconciliation_target(text,uuid) from public, anon, authenticated, service_role;

create function public.inspect_reconciliation_payment(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_event public.provider_webhook_events;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id;
  if not found or v_event.provider <> 'credmaispay_bank' or v_event.outcome <> 'unknown_charge'
    or v_event.charge_id is null or v_event.amount_cents is null
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = p_id::text and r.reopened_at is null) then
    raise exception 'payment changed or not unknown' using errcode = '22023'; end if;
  return jsonb_build_object('charge_id',v_event.charge_id,'amount_cents',v_event.amount_cents);
end $$;
revoke all on function public.inspect_reconciliation_payment(uuid) from public, anon;
grant execute on function public.inspect_reconciliation_payment(uuid) to authenticated;

create function public.request_reconciliation_link(p_id uuid,p_kind text,p_target uuid,p_reason text,p_evidence text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_event public.provider_webhook_events; v_target jsonb; v_request uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 or length(trim(coalesce(p_evidence,''))) not between 3 and 500 then
    raise exception 'reason and evidence required' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id for update;
  if not found or v_event.provider <> 'credmaispay_bank' or v_event.outcome <> 'unknown_charge' or v_event.charge_id is null
    or v_event.amount_cents is null or exists (select 1 from public.bank_charge_history h where h.charge_id = v_event.charge_id)
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = p_id::text and r.reopened_at is null) then
    raise exception 'payment changed or not unknown' using errcode = '22023'; end if;
  v_target := private.reconciliation_target(p_kind,p_target);
  if v_event.amount_cents < (v_target->>'amount_cents')::bigint then raise exception 'amount below target' using errcode = '22023'; end if;
  insert into public.reconciliation_link_requests(event_id,actor_id,target_kind,target_id,target_snapshot,reason,evidence)
  values(p_id,(select auth.uid()),p_kind,p_target,v_target,trim(p_reason),trim(p_evidence)) returning id into v_request;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values((v_target->>'store_id')::uuid,(select auth.uid()),'reconciliation.link_requested',jsonb_build_object('request_id',v_request,'event_id',p_id,'kind',p_kind,'target_id',p_target));
  return jsonb_build_object('request_id',v_request,'charge_id',v_event.charge_id,'amount_cents',v_event.amount_cents,'reference',v_target->>'reference',
    'label',v_target->>'label','customer_name',v_target->>'customer_name','store_name',v_target->>'store_name','reason',trim(p_reason),'evidence',trim(p_evidence));
end $$;
revoke all on function public.request_reconciliation_link(uuid,text,uuid,text,text) from public, anon;
grant execute on function public.request_reconciliation_link(uuid,text,uuid,text,text) to authenticated;

create function public.inspect_reconciliation_link(p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_request public.reconciliation_link_requests; v_event public.provider_webhook_events;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  select * into v_request from public.reconciliation_link_requests where id = p_request and actor_id = (select auth.uid());
  if not found or v_request.completed_at is not null or v_request.expires_at <= now() then
    raise exception 'approval expired or missing' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = v_request.event_id;
  if v_event.outcome <> 'unknown_charge' then raise exception 'payment changed' using errcode = '22023'; end if;
  return jsonb_build_object('request_id',v_request.id,'charge_id',v_event.charge_id,'amount_cents',v_event.amount_cents,'reference',v_request.target_snapshot->>'reference');
end $$;
revoke all on function public.inspect_reconciliation_link(uuid) from public, anon;
grant execute on function public.inspect_reconciliation_link(uuid) to authenticated;

create function public.complete_reconciliation_link(p_request uuid,p_charge_id text,p_amount_cents bigint,p_reference text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_request public.reconciliation_link_requests; v_event public.provider_webhook_events; v_target jsonb; v_outcome text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_request from public.reconciliation_link_requests where id = p_request for update;
  if not found or v_request.completed_at is not null or v_request.expires_at <= now()
    or not exists (select 1 from public.user_memberships m where m.user_id = v_request.actor_id and m.active and m.role = 'operator' and coalesce(m.operator_role,'admin') in ('admin','finance')) then
    raise exception 'approval expired or permission changed' using errcode = '42501'; end if;
  select * into v_event from public.provider_webhook_events where id = v_request.event_id for update;
  if v_event.outcome <> 'unknown_charge' or v_event.charge_id is distinct from p_charge_id
    or v_event.amount_cents is distinct from p_amount_cents or p_reference is distinct from v_request.target_snapshot->>'reference'
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = v_event.id::text and r.reopened_at is null) then
    raise exception 'payment changed or bank proof differs' using errcode = '22023'; end if;
  v_target := private.reconciliation_target(v_request.target_kind,v_request.target_id);
  if v_target is distinct from v_request.target_snapshot then raise exception 'target changed' using errcode = '22023'; end if;
  perform private.remember_bank_charge(p_charge_id,v_request.target_kind,v_request.target_id,(v_target->>'store_id')::uuid,p_amount_cents,null);
  v_outcome := private.apply_bank_payment(p_charge_id,p_amount_cents,coalesce(v_event.provider_paid_at,v_event.received_at));
  if v_outcome not in ('installment_paid','agreement_installment_paid','entry_paid','fee_paid','topup_paid') then
    raise exception 'payment could not be settled' using errcode = '22023'; end if;
  update public.provider_webhook_events set outcome = v_outcome, processed_at = now() where id = v_event.id;
  update public.reconciliation_link_requests set completed_at = now() where id = p_request;
  insert into public.reconciliation_reviews(kind,ref,note,reviewed_by,resolution_type,evidence,payment_outcome)
  values('payment',v_event.id::text,v_request.reason,v_request.actor_id,'linked',v_request.evidence,v_outcome);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values((v_target->>'store_id')::uuid,v_request.actor_id,'reconciliation.payment_linked',jsonb_build_object('event_id',v_event.id,'charge_id',p_charge_id,
    'amount_cents',p_amount_cents,'previous_outcome',v_event.outcome,'outcome',v_outcome,'target_kind',v_request.target_kind,'target_id',v_request.target_id,
    'bank_reference',p_reference,'bank_paid_verified',true,'reason',v_request.reason,'evidence',v_request.evidence));
  return v_outcome;
end $$;
revoke all on function public.complete_reconciliation_link(uuid,text,bigint,text) from public, anon, authenticated;
grant execute on function public.complete_reconciliation_link(uuid,text,bigint,text) to service_role;

create function public.reprocess_reconciliation_payment(p_id uuid,p_expected_outcome text,p_reason text,p_evidence text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_event public.provider_webhook_events; v_outcome text; v_store uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 or length(trim(coalesce(p_evidence,''))) not between 3 and 500 then
    raise exception 'reason and evidence required' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id for update;
  if not found or v_event.provider <> 'credmaispay_bank' or v_event.outcome is distinct from p_expected_outcome
    or v_event.outcome not in ('unknown_charge','amount_below_installment','amount_below_entry','amount_below_fee','amount_below_topup','amount_below_payoff','amount_below_bundle','amount_below_charge','installment_cancelled','entry_not_pending','fee_not_open','payoff_installments_changed','bundle_installments_changed')
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = p_id::text and r.reopened_at is null) then
    raise exception 'payment changed or not reprocessable' using errcode = '22023'; end if;
  select h.store_id into v_store from public.bank_charge_history h where h.charge_id = v_event.charge_id;
  if not found then raise exception 'bank charge needs verified link' using errcode = '22023'; end if;
  v_outcome := private.apply_bank_payment(v_event.charge_id,v_event.amount_cents,coalesce(v_event.provider_paid_at,v_event.received_at));
  if v_outcome not in ('installment_paid','agreement_installment_paid','entry_paid','fee_paid','topup_paid','payoff_paid','bundle_paid') then
    raise exception 'payment still needs review' using errcode = '22023'; end if;
  update public.provider_webhook_events set outcome = v_outcome, processed_at = now() where id = p_id;
  insert into public.reconciliation_reviews(kind,ref,note,reviewed_by,resolution_type,evidence,payment_outcome)
  values('payment',p_id::text,trim(p_reason),(select auth.uid()),'reprocessed',trim(p_evidence),v_outcome);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,(select auth.uid()),'reconciliation.payment_reprocessed',jsonb_build_object('event_id',p_id,'charge_id',v_event.charge_id,
    'amount_cents',v_event.amount_cents,'previous_outcome',v_event.outcome,'outcome',v_outcome,'reason',trim(p_reason),'evidence',trim(p_evidence)));
  return v_outcome;
end $$;
revoke all on function public.reprocess_reconciliation_payment(uuid,text,text,text) from public, anon;
grant execute on function public.reprocess_reconciliation_payment(uuid,text,text,text) to authenticated;

create function public.record_external_reconciliation(p_kind text,p_ref text,p_expected_outcome text,p_resolution text,p_reason text,p_evidence text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_item record; v_review_kind text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if p_resolution is null or p_resolution not in ('external_refund','external_credit','external_adjustment','verified_no_movement')
    or length(trim(coalesce(p_reason,''))) not between 3 and 300 or length(trim(coalesce(p_evidence,''))) not between 3 and 500 then
    raise exception 'resolution reason and evidence required' using errcode = '22023'; end if;
  if p_kind = 'payout_event' then
    perform 1 from public.pending_payout_events where transfer_id = p_ref for update;
    v_review_kind := 'payout_event';
  elsif p_kind in ('unknown_charge','duplicate_payment','payment_problem') then
    perform 1 from public.provider_webhook_events where id::text = p_ref for update;
    v_review_kind := 'payment';
  else raise exception 'invalid kind' using errcode = '22023'; end if;
  select * into v_item from private.reconciliation_items() x where x.kind = p_kind and x.ref = p_ref;
  if not found or v_item.outcome is distinct from p_expected_outcome then raise exception 'item changed' using errcode = '22023'; end if;
  insert into public.reconciliation_reviews(kind,ref,note,reviewed_by,resolution_type,evidence,payment_outcome)
  values(v_review_kind,p_ref,trim(p_reason),(select auth.uid()),p_resolution,trim(p_evidence),v_item.outcome);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_item.store_id,(select auth.uid()),'reconciliation.external_recorded',jsonb_build_object('kind',p_kind,'ref',p_ref,
    'charge_id',v_item.charge_id,'amount_cents',v_item.amount_cents,'outcome',v_item.outcome,'resolution',p_resolution,
    'reason',trim(p_reason),'evidence',trim(p_evidence),'money_moved_by_system',false));
end $$;
revoke all on function public.record_external_reconciliation(text,text,text,text,text,text) from public, anon;
grant execute on function public.record_external_reconciliation(text,text,text,text,text,text) to authenticated;

-- Old callers must use the assisted path with evidence; a note alone cannot resolve an exception.
create or replace function public.review_reconciliation_item(p_kind text,p_ref text,p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  raise exception 'use assisted reconciliation with evidence' using errcode = '22023';
end $$;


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
      (select h.store_id from public.bank_charge_history h where h.charge_id = e.charge_id),
      (select i.store_id from public.installments i where i.provider_charge_id = e.charge_id limit 1),
      (select s.store_id from public.sales s where s.entry_charge_id = e.charge_id limit 1),
      (select f.store_id from public.store_fees f where f.charge_id = e.charge_id limit 1),
      (select t.store_id from public.store_credit_topups t where t.charge_id = e.charge_id limit 1),
      (select p.store_id from public.sale_payoffs p where p.charge_id = e.charge_id limit 1),
      (select b.store_id from public.installment_bundles b where b.charge_id = e.charge_id limit 1))
  from public.provider_webhook_events e
  where e.outcome in ('unknown_charge', 'already_paid', 'installment_cancelled', 'amount_below_installment', 'entry_not_pending',
      'amount_below_entry', 'fee_not_open', 'amount_below_fee', 'amount_below_topup', 'amount_below_payoff', 'payoff_installments_changed',
      'amount_below_bundle', 'bundle_installments_changed', 'amount_below_charge')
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
