-- Asaas is the sole active financial provider. Historical migrations and events remain intact.
create table public.asaas_operations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  environment text not null check (environment in ('sandbox','production')),
  kind text not null check (kind in ('charge','transfer')),
  operation_key text not null check (length(operation_key) between 8 and 200),
  target_reference text not null check (length(target_reference) between 1 and 200),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  amount_cents bigint not null check (amount_cents > 0),
  billing_type text check (billing_type in ('PIX','BOLETO')),
  external_reference text not null,
  customer_id text,
  remote_id text,
  state text not null default 'creating' check (state in ('creating','created','uncertain','rejected','closed')),
  creator uuid not null default gen_random_uuid(),
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(environment,kind,operation_key),
  unique(environment,kind,external_reference)
);
create unique index asaas_operations_remote_idx on public.asaas_operations(environment,kind,remote_id) where remote_id is not null;
create unique index asaas_operations_active_idx on public.asaas_operations(environment,kind,target_reference)
  where state in ('creating','created','uncertain');
create index asaas_operations_store_idx on public.asaas_operations(store_id);
alter table public.asaas_operations enable row level security;
revoke all on public.asaas_operations from public,anon,authenticated;
grant select,insert,update on public.asaas_operations to service_role;
create policy asaas_operations_service on public.asaas_operations for all to service_role using (true) with check (true);

create function public.claim_asaas_operation(p_store uuid,p_environment text,p_kind text,p_key text,p_reference text,
 p_hash text,p_amount bigint,p_billing text,p_external text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v public.asaas_operations;v_generation uuid;v_key text;v_external text;begin
 if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_environment||':'||p_kind||':'||p_reference,0));
 select * into v from public.asaas_operations where environment=p_environment and kind=p_kind and target_reference=p_reference
  and state in ('creating','created','uncertain') for update;
 if found then
  if v.store_id<>p_store or v.request_hash<>p_hash or v.amount_cents<>p_amount or v.billing_type is distinct from p_billing then
   raise exception 'active operation differs; reconcile or cancel at Asaas first' using errcode='22023';end if;
  return to_jsonb(v)||jsonb_build_object('owner',false);
 end if;
 select id into v_generation from public.asaas_operations where environment=p_environment and kind=p_kind and target_reference=p_reference and state='closed' order by created_at desc,id desc limit 1;
 v_key:=p_key||case when v_generation is null then '' else ':'||v_generation::text end;
 v_external:=p_external||case when v_generation is null then '' else ':'||v_generation::text end;
 insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,external_reference)
 values(p_store,p_environment,p_kind,v_key,p_reference,p_hash,p_amount,p_billing,v_external)
 on conflict(environment,kind,operation_key) do update set state='creating',creator=gen_random_uuid(),updated_at=now()
 where asaas_operations.state='rejected' and asaas_operations.request_hash=excluded.request_hash
 returning * into v;
 if not found then raise exception 'operation already closed' using errcode='22023';end if;
 return to_jsonb(v)||jsonb_build_object('owner',true);
end$$;
revoke all on function public.claim_asaas_operation(uuid,text,text,text,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.claim_asaas_operation(uuid,text,text,text,text,text,bigint,text,text) to service_role;

create function public.attach_asaas_boleto(p_kind text,p_id uuid,p_charge text,p_url text,p_line text,p_amount bigint,p_copy text,p_expiry timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare v_store uuid;v_current text;v_amount bigint;begin
 if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501';end if;
 if p_charge !~ '^asaas:(production|sandbox):pay_[A-Za-z0-9_-]+$' or p_url !~ '^https://' or length(p_url)>2048 or length(coalesce(p_line,''))>120
  or p_amount is null or p_amount<=0 then raise exception 'invalid boleto' using errcode='22023';end if;
 if p_kind='installment' then
  select i.store_id,i.provider_charge_id,i.amount_cents into v_store,v_current,v_amount from public.installments i
   join public.sales s on s.id=i.sale_id where i.id=p_id and i.status not in ('paid','cancelled') and i.agreement_id is null and s.status='active' for update of i;
 elsif p_kind='agreement_installment' then
  select i.store_id,i.pix_charge_id,i.amount_cents into v_store,v_current,v_amount from public.agreement_installments i
   join public.agreements a on a.id=i.agreement_id join public.sales s on s.id=a.sale_id
   where i.id=p_id and i.status='open' and a.status='active' and s.status='active' for update of i;
 elsif p_kind='fee' then
  select store_id,charge_id,amount_cents into v_store,v_current,v_amount from public.store_fees where id=p_id and status='open' for update;
 else raise exception 'invalid kind' using errcode='22023';end if;
 if v_store is null or p_amount<v_amount then raise exception 'debt changed' using errcode='22023';end if;
 if v_current is not null and v_current<>p_charge and not exists(
   select 1 from public.asaas_operations where remote_id=split_part(v_current,':',3) and environment=split_part(v_current,':',2) and kind='charge' and store_id=v_store
    and target_reference=p_kind||':'||p_id::text and state='closed' and v_current like 'asaas:%'
 ) then raise exception 'previous charge cancellation not verified' using errcode='22023';end if;
 if not exists(select 1 from public.asaas_operations where remote_id=split_part(p_charge,':',3) and environment=split_part(p_charge,':',2) and kind='charge' and store_id=v_store and billing_type='BOLETO' and amount_cents=p_amount and state='created') then
  raise exception 'unverified Asaas charge' using errcode='22023';end if;
 perform private.remember_bank_charge(p_charge,p_kind,p_id,v_store,p_amount,p_expiry);
 if p_kind='installment' then
  update public.installments set provider_charge_id=p_charge,boleto_url=p_url,digitable_line=p_line,status='issued',issued_at=coalesce(issued_at,now()),pix_copy_paste=p_copy,pix_expires_at=p_expiry where id=p_id;
 elsif p_kind='agreement_installment' then
  update public.agreement_installments set pix_charge_id=p_charge,boleto_url=p_url,digitable_line=p_line,pix_copy_paste=p_copy,pix_expires_at=p_expiry where id=p_id;
 else
  update public.store_fees set charge_id=p_charge,boleto_url=p_url,digitable_line=p_line,pix_copy_paste=p_copy,charge_expires_at=p_expiry where id=p_id;
 end if;
end$$;
revoke all on function public.attach_asaas_boleto(text,uuid,text,text,text,bigint,text,timestamptz) from public,anon,authenticated;
grant execute on function public.attach_asaas_boleto(text,uuid,text,text,text,bigint,text,timestamptz) to service_role;

-- Provider fees are kept separate: customer settlement and store share always use the gross amount.
create table public.asaas_receipts (
 environment text not null check(environment in ('sandbox','production')),
 payment_id text not null,
 operation_id uuid not null references public.asaas_operations(id),
 gross_cents bigint not null check(gross_cents>0),
 net_cents bigint not null check(net_cents>=0),
 fee_cents bigint not null check(fee_cents>=0),
 received_at timestamptz not null,
 primary key(environment,payment_id),
 check(gross_cents=net_cents+fee_cents)
);
alter table public.asaas_receipts enable row level security;
revoke all on public.asaas_receipts from public,anon,authenticated;
grant select,insert on public.asaas_receipts to service_role;
create policy asaas_receipts_service on public.asaas_receipts for all to service_role using(true) with check(true);
create or replace function public.record_provider_payment(p_provider text,p_event_id text,p_charge_id text,p_amount_cents bigint,p_paid_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_outcome text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_provider is distinct from 'asaas' or length(coalesce(p_event_id,'')) not between 1 and 200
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

create or replace function public.inspect_reconciliation_payment(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_event public.provider_webhook_events;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id;
  if not found or v_event.provider <> 'asaas' or v_event.outcome <> 'unknown_charge'
    or v_event.charge_id is null or v_event.amount_cents is null
    or exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = p_id::text and r.reopened_at is null) then
    raise exception 'payment changed or not unknown' using errcode = '22023'; end if;
  return jsonb_build_object('charge_id',v_event.charge_id,'amount_cents',v_event.amount_cents);
end $$;

create or replace function public.request_reconciliation_link(p_id uuid,p_kind text,p_target uuid,p_reason text,p_evidence text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_event public.provider_webhook_events; v_target jsonb; v_request uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 or length(trim(coalesce(p_evidence,''))) not between 3 and 500 then
    raise exception 'reason and evidence required' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id for update;
  if not found or v_event.provider <> 'asaas' or v_event.outcome <> 'unknown_charge' or v_event.charge_id is null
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

create or replace function public.reprocess_reconciliation_payment(p_id uuid,p_expected_outcome text,p_reason text,p_evidence text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_event public.provider_webhook_events; v_outcome text; v_store uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 or length(trim(coalesce(p_evidence,''))) not between 3 and 500 then
    raise exception 'reason and evidence required' using errcode = '22023'; end if;
  select * into v_event from public.provider_webhook_events where id = p_id for update;
  if not found or v_event.provider <> 'asaas' or v_event.outcome is distinct from p_expected_outcome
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

create function public.remember_asaas_charge(p_operation uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v public.asaas_operations;v_kind text;v_id uuid;v_store uuid;begin
 if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501';end if;
 select * into v from public.asaas_operations where id=p_operation and kind='charge';
 if not found or v.remote_id is null or v.customer_id is null then raise exception 'charge not recorded' using errcode='22023';end if;
 v_kind:=split_part(v.target_reference,':',1);v_id:=split_part(v.target_reference,':',2)::uuid;
 -- Aggregate charges receive their real aggregate ID when the existing attach RPC runs.
 if v_kind in ('payoff','bundle') then return;end if;
 if v_kind='installment' then select store_id into v_store from public.installments where id=v_id;
 elsif v_kind='agreement_installment' then select store_id into v_store from public.agreement_installments where id=v_id;
 elsif v_kind='entry' then select store_id into v_store from public.sales where id=v_id;
 elsif v_kind='fee' then select store_id into v_store from public.store_fees where id=v_id;
 elsif v_kind='topup' then select store_id into v_store from public.store_credit_topups where id=v_id;
 end if;
 if v_store is distinct from v.store_id then raise exception 'charge store mismatch' using errcode='22023';end if;
 perform private.remember_bank_charge('asaas:'||v.environment||':'||v.remote_id,v_kind,v_id,v_store,v.amount_cents,now()+interval '3 days');
end$$;
revoke all on function public.remember_asaas_charge(uuid) from public,anon,authenticated;
grant execute on function public.remember_asaas_charge(uuid) to service_role;
create table public.asaas_webhook_log (
 event_id text primary key check(length(event_id) between 1 and 200),
 event_type text not null,
 remote_id text not null,
 received_at timestamptz not null default now(),
 processed_at timestamptz,
 outcome text
);
create index asaas_webhook_pending_idx on public.asaas_webhook_log(received_at) where processed_at is null;
alter table public.asaas_webhook_log enable row level security;
revoke all on public.asaas_webhook_log from public,anon,authenticated;
grant select,insert,update on public.asaas_webhook_log to service_role;
create policy asaas_webhook_service on public.asaas_webhook_log for all to service_role using(true) with check(true);
-- A verified webhook can recover a transfer committed before its HTTP response was received.
create function public.attach_recovered_asaas_transfer(p_operation uuid,p_transfer text)
returns void language plpgsql security definer set search_path='' as $$
declare v public.asaas_operations;v_payout public.store_payouts;v_batch public.store_payout_batches;v_match text[];v_key text;begin
 if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501';end if;
 select * into v from public.asaas_operations where id=p_operation and kind='transfer' and state='created' for update;
 if not found or p_transfer is distinct from 'asaas:'||v.environment||':'||v.remote_id then raise exception 'unverified transfer' using errcode='22023';end if;
 v_match:=regexp_match(v.target_reference,'^repasse-lote-([0-9a-f-]{36})(-r[0-9]+)?$');
 if v_match is not null then
  select * into v_batch from public.store_payout_batches where id=v_match[1]::uuid for update;
  v_key:='repasse-lote-'||v_batch.id::text||case when v_batch.key_generation>0 then '-r'||v_batch.key_generation::text else '' end;
  if v_batch.id is null or v_batch.store_id<>v.store_id or v_batch.amount_cents<>v.amount_cents or v_key<>v.target_reference
    or v_batch.status not in ('processing','completed') or (v_batch.provider_transfer_id is not null and v_batch.provider_transfer_id<>p_transfer) then
    raise exception 'batch changed' using errcode='22023';end if;
  update public.store_payout_batches set provider_transfer_id=p_transfer where id=v_batch.id;
 else
  v_match:=regexp_match(v.target_reference,'^repasse-([0-9a-f-]{36})(-r[0-9]+)?$');
  if v_match is null then raise exception 'invalid payout reference' using errcode='22023';end if;
  select * into v_payout from public.store_payouts where id=v_match[1]::uuid for update;
  v_key:='repasse-'||v_payout.id::text||case when v_payout.key_generation>0 then '-r'||v_payout.key_generation::text else '' end;
  if v_payout.id is null or v_payout.store_id<>v.store_id or v_payout.amount_cents<>v.amount_cents or v_key<>v.target_reference
    or v_payout.status not in ('processing','completed') or (v_payout.provider_transfer_id is not null and v_payout.provider_transfer_id<>p_transfer) then
    raise exception 'payout changed' using errcode='22023';end if;
  update public.store_payouts set provider_transfer_id=p_transfer where id=v_payout.id;
 end if;
end$$;
revoke all on function public.attach_recovered_asaas_transfer(uuid,text) from public,anon,authenticated;
grant execute on function public.attach_recovered_asaas_transfer(uuid,text) to service_role;