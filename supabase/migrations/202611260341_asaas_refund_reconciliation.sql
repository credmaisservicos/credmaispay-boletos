-- A partial return does not identify which financing charges were retained for early payoff.
create or replace function private.sale_payoff_items(p_sale_id uuid,p_on date)
returns table(installment_id uuid,installment_number integer,due_on date,amount_cents bigint,
  late_charges_cents bigint,discount_cents bigint,pay_cents bigint)
language sql stable security definer set search_path='' as $$
  select x.id,x.installment_number,x.due_on,x.amount_cents,x.late,x.discount,x.amount_cents+x.late-x.discount
  from (
    select i.id,i.installment_number,i.due_on,i.amount_cents,
      case when i.due_on<p_on then private.late_charges_cents(i.sale_id,i.amount_cents,i.due_on,p_on) else 0 end as late,
      case when i.due_on>p_on then greatest(i.amount_cents-(r.upto_cents-r.before_cents),0) else 0 end as discount
    from public.installments i cross join lateral private.installment_principal_range(i.id) r
    where i.sale_id=p_sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null
      and not exists(select 1 from public.installments x where x.sale_id=p_sale_id and x.status not in ('paid','cancelled')
        and x.agreement_id is null and x.due_on>p_on and x.contract_amount_cents>x.amount_cents)
  ) x order by x.installment_number;
$$;

create index provider_webhook_events_asaas_followup_idx on public.provider_webhook_events(charge_id,received_at)
  where provider='asaas' and outcome in ('duplicate','installment_paid','entry_paid','fee_paid','topup_paid',
    'payoff_paid','agreement_installment_paid','bundle_paid');

create function private.asaas_dispute_resolved(p_charge_id text,p_disputed_at timestamptz)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from public.provider_webhook_events e where e.provider='asaas' and e.charge_id=p_charge_id
      and e.outcome='asaas:PAYMENT_REFUNDED' and e.asaas_refunded_cents is not null
  ) or exists(
    select 1 from public.provider_webhook_events e
    join public.asaas_webhook_log w on w.event_id=e.event_id
    where e.provider='asaas' and e.charge_id=p_charge_id and e.received_at>p_disputed_at
      and e.outcome in ('duplicate','installment_paid','entry_paid','fee_paid','topup_paid','payoff_paid','agreement_installment_paid','bundle_paid')
      and w.event_type in ('PAYMENT_CONFIRMED','PAYMENT_RECEIVED')
      and w.outcome in ('duplicate','installment_paid','entry_paid','fee_paid','topup_paid','payoff_paid','agreement_installment_paid','bundle_paid')
  );
$$;
revoke all on function private.asaas_dispute_resolved(text,timestamptz) from public,anon,authenticated,service_role;

alter function private.reconciliation_items() rename to reconciliation_items_before_asaas_refunds;
revoke all on function private.reconciliation_items_before_asaas_refunds() from public,anon,authenticated,service_role;
create function private.reconciliation_items()
returns table(kind text,ref text,happened_at timestamptz,charge_id text,amount_cents bigint,outcome text,store_id uuid)
language sql stable security definer set search_path='' as $$
  select r.kind,r.ref,r.happened_at,r.charge_id,coalesce(e.asaas_refunded_cents,r.amount_cents),r.outcome,r.store_id
  from private.reconciliation_items_before_asaas_refunds() r
  left join public.provider_webhook_events e on e.id=(
    case when r.kind='payment_problem' and r.outcome in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED') then r.ref::uuid end
  )
  where case when r.outcome in ('asaas:PAYMENT_CHARGEBACK_REQUESTED','asaas:PAYMENT_CHARGEBACK_DISPUTE','asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL')
    then not private.asaas_dispute_resolved(r.charge_id,r.happened_at) else true end
    and (e.asaas_refunded_cents is null or not exists(
      select 1 from public.provider_webhook_events p join private.asaas_installment_refunds f on f.payment_event_id=p.id
      where p.provider='asaas' and p.charge_id=r.charge_id and p.outcome='installment_paid'
        and f.total_refunded_cents>=e.asaas_refunded_cents
    ));
$$;
revoke all on function private.reconciliation_items() from public,anon,authenticated,service_role;

create function private.require_asaas_dispute_outcome()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.kind='payment' and new.ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if exists(select 1 from public.provider_webhook_events e where e.id=new.ref::uuid
      and e.provider='asaas' and e.outcome in ('asaas:PAYMENT_CHARGEBACK_REQUESTED','asaas:PAYMENT_CHARGEBACK_DISPUTE','asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL')
      and not private.asaas_dispute_resolved(e.charge_id,e.received_at)) then
      raise exception 'Asaas dispute outcome pending' using errcode='22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.require_asaas_dispute_outcome() from public,anon,authenticated,service_role;
create trigger reconciliation_require_asaas_dispute_outcome before insert on public.reconciliation_reviews
  for each row execute function private.require_asaas_dispute_outcome();
