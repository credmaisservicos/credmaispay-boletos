alter table public.provider_webhook_events add column asaas_refunded_cents bigint
  check (asaas_refunded_cents > 0 and asaas_refunded_cents <= amount_cents);

alter table public.installments add column contract_amount_cents bigint
  check (contract_amount_cents >= amount_cents);

create or replace function private.installment_principal_range(p_installment_id uuid)
returns table(before_cents bigint, upto_cents bigint) language sql stable security definer set search_path='' as $$
  with target as (
    select i.sale_id, i.installment_number from public.installments i where i.id=p_installment_id
  ), totals as (
    select s.sale_amount_cents-s.entry_cents as principal,
      sum(coalesce(i.contract_amount_cents,i.amount_cents)) as total,
      sum(coalesce(i.contract_amount_cents,i.amount_cents)) filter (where i.installment_number<=t.installment_number) as upto,
      coalesce(sum(coalesce(i.contract_amount_cents,i.amount_cents)) filter (where i.installment_number<t.installment_number),0) as before
    from target t join public.sales s on s.id=t.sale_id join public.installments i on i.sale_id=t.sale_id
    group by s.sale_amount_cents,s.entry_cents
  )
  select floor(principal::numeric*before/total)::bigint,floor(principal::numeric*upto/total)::bigint from totals;
$$;

create index provider_webhook_events_asaas_refund_idx on public.provider_webhook_events(charge_id,asaas_refunded_cents)
  where provider='asaas' and asaas_refunded_cents is not null;

drop function public.record_asaas_payment_review(text,text,text,bigint);
create function public.record_asaas_payment_review(p_event_id text,p_charge_id text,p_outcome text,p_amount_cents bigint,
  p_refunded_cents bigint default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if length(coalesce(p_event_id,'')) not between 1 and 200
    or coalesce(p_charge_id,'') !~ '^asaas:(sandbox|production):[A-Za-z0-9_-]+$'
    or length(p_charge_id)>140 or p_amount_cents is null or p_amount_cents<=0
    or p_outcome is null or p_outcome not in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED',
      'asaas:PAYMENT_REFUND_IN_PROGRESS','asaas:PAYMENT_DELETED','asaas:PAYMENT_RECEIVED_IN_CASH_UNDONE',
      'asaas:PAYMENT_CHARGEBACK_REQUESTED','asaas:PAYMENT_CHARGEBACK_DISPUTE','asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL')
    or (p_refunded_cents is not null and (
      (p_outcome='asaas:PAYMENT_REFUNDED' and p_refunded_cents<>p_amount_cents)
      or (p_outcome='asaas:PAYMENT_PARTIALLY_REFUNDED' and p_refunded_cents not between 1 and p_amount_cents-1)
      or p_outcome not in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED')
    )) then raise exception 'invalid Asaas review event' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('asaas:'||p_charge_id,0));
  insert into public.provider_webhook_events(provider,event_id,charge_id,amount_cents,processed_at,outcome,asaas_refunded_cents)
  values('asaas',p_event_id,p_charge_id,p_amount_cents,now(),p_outcome,p_refunded_cents)
  on conflict(provider,event_id) do nothing;
  if found then
    perform public.flag_payment_review(p_charge_id,p_outcome,p_amount_cents);
  elsif p_refunded_cents is not null then
    update public.provider_webhook_events set asaas_refunded_cents=p_refunded_cents
    where provider='asaas' and event_id=p_event_id and charge_id=p_charge_id and outcome=p_outcome
      and amount_cents=p_amount_cents and asaas_refunded_cents is null;
  end if;
end;
$$;
revoke all on function public.record_asaas_payment_review(text,text,text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.record_asaas_payment_review(text,text,text,bigint,bigint) to service_role;

create table private.asaas_installment_refunds (
  refund_event_id uuid primary key references public.provider_webhook_events(id),
  payment_event_id uuid not null references public.provider_webhook_events(id),
  installment_id uuid not null references public.installments(id),
  approval_id uuid not null unique references private.dual_approvals(id),
  total_refunded_cents bigint not null check(total_refunded_cents>0),
  refund_cents bigint not null check(refund_cents>0 and refund_cents<=total_refunded_cents),
  reopened_cents bigint not null check(reopened_cents>0),
  original_settlement jsonb,
  created_at timestamptz not null default now(),
  unique(payment_event_id,total_refunded_cents)
);
create index asaas_installment_refunds_installment_idx on private.asaas_installment_refunds(installment_id,created_at desc);
alter table private.asaas_installment_refunds enable row level security;
revoke all on private.asaas_installment_refunds from public,anon,authenticated,service_role;
create trigger asaas_installment_refunds_immutable before update or delete on private.asaas_installment_refunds
  for each row execute function private.immutable_bank_charge();

create or replace function private.review_dual_approval(p_action text,p_object uuid,p_store uuid,p_amount bigint,p_snapshot jsonb,
  p_request_id uuid default null)
returns text language plpgsql set search_path='' as $$
declare
  v_limit bigint;
  v_pending private.dual_approvals;
  v_actor uuid:=(select auth.uid());
  v_sha text:=encode(extensions.digest(p_snapshot::text,'sha256'),'hex');
  v_explicit_review boolean:=p_action in ('installment_loss','store_fee_manual','asaas_installment_refund');
begin
  select * into v_pending from private.dual_approvals where action=p_action and object_id=p_object
    and approved_at is null and invalidated_at is null for update;
  if p_request_id is not null and v_pending.id is distinct from p_request_id then return 'changed'; end if;
  if v_pending.id is null then
    if p_action<>'asaas_installment_refund' then
      select dual_approval_limit_cents into strict v_limit from public.platform_settings where singleton for share;
      if (v_limit is null or p_amount<=v_limit) and not exists(
        select 1 from private.dual_approvals where action=p_action and object_id=p_object
      ) then return 'approved'; end if;
    end if;
    insert into private.dual_approvals(action,object_id,store_id,amount_cents,snapshot_sha256,requested_by,review_details)
    values(p_action,p_object,p_store,p_amount,v_sha,v_actor,case when v_explicit_review then p_snapshot else '{}'::jsonb end)
    returning * into v_pending;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,v_actor,'finance.dual_approval_requested',
      jsonb_build_object('request_id',v_pending.id,'action',p_action,'object_id',p_object,'amount_cents',p_amount));
    return 'awaiting_second';
  end if;
  if v_explicit_review and p_request_id is null then return 'awaiting_second'; end if;
  if v_pending.requested_by=v_actor and p_action<>'advance' then return 'own_request'; end if;
  if v_pending.snapshot_sha256 is distinct from v_sha or v_pending.amount_cents is distinct from p_amount
    or v_pending.store_id is distinct from p_store
    or not exists(select 1 from public.user_memberships where user_id=v_pending.requested_by
      and active and role='operator' and operator_role in ('admin','finance')) then
    update private.dual_approvals set invalidated_at=now() where id=v_pending.id;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,v_actor,'finance.dual_approval_invalidated',
      jsonb_build_object('request_id',v_pending.id,'action',p_action,'object_id',p_object));
    return 'changed';
  end if;
  if v_pending.requested_by=v_actor then return 'own_request'; end if;
  update private.dual_approvals set approved_by=v_actor,approved_at=now() where id=v_pending.id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store,v_actor,'finance.dual_approval_confirmed',
    jsonb_build_object('request_id',v_pending.id,'requested_by',v_pending.requested_by,'action',p_action,
      'object_id',p_object,'amount_cents',p_amount));
  return 'approved';
end;
$$;

create function public.asaas_refund_case(p_id uuid)
returns table(event_id text,charge_id text,outcome text,amount_cents bigint)
language sql stable security definer set search_path='' as $$
  select e.event_id,e.charge_id,e.outcome,e.amount_cents
  from public.provider_webhook_events e join public.bank_charge_history h on h.charge_id=e.charge_id
  where (select private.operator_can('finance')) and (select private.recent_mfa(300))
    and e.id=p_id and e.provider='asaas' and h.target_kind='installment'
    and e.outcome in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED');
$$;

create function public.pending_asaas_refund_approvals(p_events uuid[])
returns table(event_id uuid,id uuid,requested_by_me boolean,amount_cents bigint,reason text)
language sql stable security definer set search_path='' as $$
  select q.object_id,q.id,q.requested_by=(select auth.uid()),q.amount_cents,q.review_details->>'reason'
  from private.dual_approvals q
  where (select private.operator_can('finance')) and cardinality(p_events)<=100
    and q.action='asaas_installment_refund' and q.object_id=any(p_events)
    and q.approved_at is null and q.invalidated_at is null;
$$;

alter table public.reconciliation_reviews drop constraint reconciliation_reviews_resolution_type_check,
  add constraint reconciliation_reviews_resolution_type_check check(resolution_type in (
    'legacy_review','reprocessed','linked','external_refund','external_credit','external_adjustment','verified_no_movement','installment_reopened'
  ));

create function public.reopen_asaas_refunded_installment(p_id uuid,p_refunded_cents bigint,p_reason text default null,p_request_id uuid default null)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_event public.provider_webhook_events;
  v_payment public.provider_webhook_events;
  v_charge public.bank_charge_history;
  v_sale public.sales;
  v_item public.installments;
  v_approval private.dual_approvals;
  v_applied bigint;
  v_balance bigint;
  v_reason text:=trim(coalesce(p_reason,''));
  v_reviewer_reason text;
  v_review text;
  v_snapshot jsonb;
  v_original jsonb;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select * into v_event from public.provider_webhook_events where id=p_id and provider='asaas'
    and outcome in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED');
  if not found then return 'unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended('asaas:'||v_event.charge_id,0));
  select * into v_event from public.provider_webhook_events where id=p_id for update;
  if v_event.asaas_refunded_cents is null or v_event.asaas_refunded_cents is distinct from p_refunded_cents then
    return 'amount_unconfirmed';
  end if;
  if exists(select 1 from public.provider_webhook_events e where e.provider='asaas' and e.charge_id=v_event.charge_id
    and e.asaas_refunded_cents>v_event.asaas_refunded_cents) then return 'changed'; end if;
  if exists(select 1 from public.reconciliation_reviews r where r.kind='payment' and r.ref=p_id::text and r.reopened_at is null) then
    return 'changed';
  end if;
  select * into v_charge from public.bank_charge_history where charge_id=v_event.charge_id and target_kind='installment';
  if not found then return 'unavailable'; end if;
  select s.* into v_sale from public.sales s join public.installments i on i.sale_id=s.id where i.id=v_charge.target_id for update of s;
  if not found or v_sale.status<>'active' or v_sale.payout_model<>'advance'
    or not private.sale_contract_payment_allowed(v_sale.id)
    or v_sale.cancellation_pending_at>now()-interval '10 minutes' then return 'unavailable'; end if;
  select * into v_item from public.installments where id=v_charge.target_id for update;
  if not found or v_item.store_id<>v_charge.store_id or v_item.agreement_id is not null
    or v_item.status='cancelled' or v_item.written_off_at is not null or private.customer_payment_proof_pending(v_sale.id)
    or exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id and c.expires_at>now())
    or exists(select 1 from public.sale_payoffs p where p.sale_id=v_sale.id and p.status='open')
    or exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open' and v_item.id=any(b.installment_ids))
    or exists(select 1 from public.pix_automatic_authorizations a where a.sale_id=v_sale.id and a.status in ('created','active'))
    or exists(select 1 from public.asaas_operations o where o.kind='charge' and o.target_reference='installment:'||v_item.id::text
      and o.state in ('creating','created','uncertain')
      and ('asaas:'||o.environment||':'||o.remote_id is distinct from v_event.charge_id or o.state<>'created')) then
    return 'unavailable';
  end if;
  perform 1 from public.payment_receipts r where r.installment_id=v_item.id and r.status in ('pending','sending') order by r.id for update;
  if exists(select 1 from public.payment_receipts r where r.installment_id=v_item.id and r.status='sending') then return 'unavailable'; end if;

  select * into v_payment from public.provider_webhook_events e
  where e.provider='asaas' and e.charge_id=v_event.charge_id and e.outcome='installment_paid' order by e.received_at,e.id limit 1;
  if not found or v_payment.amount_cents<>v_event.amount_cents or v_payment.provider_paid_at is null
    or exists(select 1 from public.provider_webhook_events e where e.provider='asaas' and e.charge_id=v_event.charge_id
      and e.outcome='installment_paid' and e.id<>v_payment.id) then return 'amount_unconfirmed'; end if;
  select coalesce(max(r.total_refunded_cents),0) into v_applied from private.asaas_installment_refunds r where r.payment_event_id=v_payment.id;
  if v_applied>=v_event.asaas_refunded_cents then return 'changed'; end if;

  if v_applied=0 then
    if v_item.status<>'paid' or v_item.paid_method is distinct from 'bank'
      or v_item.provider_charge_id is distinct from v_event.charge_id
      or v_item.paid_at is distinct from v_payment.provider_paid_at
      or v_item.paid_amount_cents is distinct from v_payment.amount_cents then return 'amount_unconfirmed'; end if;
    if v_event.asaas_refunded_cents<v_payment.amount_cents and v_payment.amount_cents<>v_item.amount_cents then
      return 'allocation_unconfirmed';
    end if;
    v_balance:=least(v_event.asaas_refunded_cents,v_item.amount_cents);
    v_original:=jsonb_build_object('amount_cents',v_item.amount_cents,'paid_amount_cents',v_item.paid_amount_cents,
      'late_charges_cents',v_item.late_charges_cents,'paid_at',v_item.paid_at,'paid_method',v_item.paid_method,
      'status',v_item.status,'charge_id',v_item.provider_charge_id);
  else
    if v_item.status not in ('scheduled','overdue') or v_item.provider_charge_id is not null or v_item.amount_cents<>v_applied
      or (select r.payment_event_id from private.asaas_installment_refunds r where r.installment_id=v_item.id
        order by r.created_at desc,r.refund_event_id desc limit 1) is distinct from v_payment.id then return 'unavailable'; end if;
    v_balance:=v_event.asaas_refunded_cents;
  end if;
  if p_request_id is not null then
    if length(v_reason) not between 3 and 300 then raise exception 'reviewer reason required' using errcode='22023'; end if;
    v_reviewer_reason:=v_reason;
    select * into v_approval from private.dual_approvals where id=p_request_id and action='asaas_installment_refund'
      and object_id=p_id and approved_at is null and invalidated_at is null;
    if not found then return 'changed'; end if;
    v_reason:=v_approval.review_details->>'reason';
  end if;
  if length(v_reason) not between 3 and 300 then raise exception 'reason required' using errcode='22023'; end if;
  v_snapshot:=jsonb_build_object('reason',v_reason,'payment_event_id',v_payment.id,'charge_id',v_event.charge_id,
    'installment_id',v_item.id,'before_cents',v_item.amount_cents,'before_status',v_item.status,
    'due_on',v_item.due_on,'late_fee_bps',v_sale.late_fee_bps,'late_interest_monthly_bps',v_sale.late_interest_monthly_bps,
    'previously_refunded_cents',v_applied,'total_refunded_cents',v_event.asaas_refunded_cents,'balance_cents',v_balance);
  v_review:=private.review_dual_approval('asaas_installment_refund',p_id,v_item.store_id,v_balance,v_snapshot,p_request_id);
  if v_review<>'approved' then return v_review; end if;

  insert into private.asaas_installment_refunds(refund_event_id,payment_event_id,installment_id,approval_id,
    total_refunded_cents,refund_cents,reopened_cents,original_settlement)
  values(p_id,v_payment.id,v_item.id,p_request_id,v_event.asaas_refunded_cents,v_event.asaas_refunded_cents-v_applied,v_balance,v_original);
  update public.asaas_operations o set state='closed',updated_at=now()
  where o.kind='charge' and o.target_reference='installment:'||v_item.id::text and o.state='created'
    and 'asaas:'||o.environment||':'||o.remote_id=v_event.charge_id;
  update public.installments set contract_amount_cents=coalesce(v_item.contract_amount_cents,v_item.amount_cents),
    amount_cents=v_balance,status=case when due_on<v_today then 'overdue' else 'scheduled' end,
    paid_at=null,paid_amount_cents=null,late_charges_cents=0,paid_method=null,provider_charge_id=null,
    boleto_url=null,digitable_line=null,pix_copy_paste=null,pix_expires_at=null,issued_at=null
  where id=v_item.id;
  update public.notification_jobs set status='scheduled',updated_at=now()
  where installment_id=v_item.id and status='cancelled' and scheduled_on>=v_today;
  update public.payment_receipts set status='expired' where installment_id=v_item.id and status='pending';

  insert into public.reconciliation_reviews(kind,ref,note,reviewed_by,resolution_type,evidence,payment_outcome)
  values('payment',p_id::text,v_reason,(select auth.uid()),'installment_reopened',v_event.charge_id,v_event.outcome);
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_item.store_id,v_sale.application_id,(select auth.uid()),'installment.asaas_refund_reopened',
    v_snapshot||jsonb_build_object('request_id',p_request_id,'refund_event_id',p_id,'original_settlement',v_original,
      'requested_by',v_approval.requested_by,'reviewer_reason',v_reviewer_reason,'installment_number',v_item.installment_number));
  return 'approved';
end;
$$;

revoke all on function public.asaas_refund_case(uuid),public.pending_asaas_refund_approvals(uuid[]),
  public.reopen_asaas_refunded_installment(uuid,bigint,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.asaas_refund_case(uuid),public.pending_asaas_refund_approvals(uuid[]),
  public.reopen_asaas_refunded_installment(uuid,bigint,text,uuid) to authenticated;
notify pgrst,'reload schema';
