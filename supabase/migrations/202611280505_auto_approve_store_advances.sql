alter table public.platform_settings
  add column payout_auto_limit_cents bigint check (payout_auto_limit_cents between 1 and 99999999999);

create table private.advance_destination_snapshots (
  payout_id uuid primary key references public.store_payouts(id) on delete cascade,
  destination_sha256 text not null,
  claimed_automatically boolean not null default false
);
alter table private.advance_destination_snapshots enable row level security;
revoke all on private.advance_destination_snapshots from public,anon,authenticated,service_role;

create function private.capture_advance_destination() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into private.advance_destination_snapshots(payout_id,destination_sha256)
  select new.id,encode(extensions.digest(private.store_advance_snapshot(new.sale_id,s)::text,'sha256'),'hex')
  from public.stores s where s.id=new.store_id;
  return null;
end;
$$;

create trigger store_payouts_capture_advance_destination
after insert on public.store_payouts for each row
when (new.source='advance' and new.status='awaiting_approval' and new.eligible_at is not null)
execute function private.capture_advance_destination();

create function public.set_payout_auto_limit(p_limit_cents bigint) returns void
language plpgsql security definer set search_path='' as $$
declare v_old bigint;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_limit_cents is not null and p_limit_cents not between 1 and 99999999999 then
    raise exception 'invalid automatic advance limit' using errcode='22023';
  end if;
  select payout_auto_limit_cents into strict v_old from public.platform_settings where singleton for update;
  if v_old is not distinct from p_limit_cents then return; end if;
  update public.platform_settings set payout_auto_limit_cents=p_limit_cents where singleton;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'finance.payout_auto_limit_changed',
    jsonb_build_object('before_cents',v_old,'after_cents',p_limit_cents));
end;
$$;

create function public.claim_automatic_store_advances(p_balance_cents bigint,p_balance_started_at timestamptz) returns table (
  payout_id uuid,store_id uuid,amount_cents bigint,payout_method text,payout_destination text,
  payout_pix_key_type text,store_name text,protocol text,source text,installment_number integer,key_generation integer
)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare
  v_cap bigint;
  v_available bigint;
  v_candidate record;
  v_store public.stores;
  v_payout public.store_payouts;
  v_claimed integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if coalesce(p_balance_cents,0)<=0 or p_balance_started_at is null
    or p_balance_started_at<now()-interval '1 minute' or p_balance_started_at>clock_timestamp() then return; end if;
  if not pg_try_advisory_xact_lock(hashtext('public.claim_automatic_store_advances')) then return; end if;
  select least(payout_auto_limit_cents,dual_approval_limit_cents) into v_cap
    from public.platform_settings where singleton and not payout_daily_batch and payout_auto_limit_cents is not null for share;
  if v_cap is null or v_cap<=0 then return; end if;

  -- Concurrent sends after the balance request began may not be reflected in the response.
  select p_balance_cents-coalesce(sum(amount_cents),0) into v_available
  from public.store_payouts where status in ('pending','processing') or (status='completed' and completed_at>=p_balance_started_at);
  if v_available<=0 then return; end if;

  for v_candidate in
    select p.id,p.sale_id,p.store_id,a.protocol
    from public.store_payouts p
    join private.advance_destination_snapshots snapshot on snapshot.payout_id=p.id
    join public.sales sa on sa.id=p.sale_id
    join public.stores s on s.id=p.store_id
    join public.applications a on a.id=sa.application_id
    where p.source='advance' and p.status='awaiting_approval' and p.attempts=0
      and not exists (
        select 1 from public.provider_webhook_events e where e.charge_id=sa.entry_charge_id and e.provider='asaas'
          and (
            e.outcome in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED','asaas:PAYMENT_RECEIVED_IN_CASH_UNDONE')
            or (e.outcome='asaas:PAYMENT_REFUND_IN_PROGRESS' and not private.asaas_dispute_resolved(e.charge_id,e.received_at))
            or (e.outcome in ('asaas:PAYMENT_CHARGEBACK_REQUESTED','asaas:PAYMENT_CHARGEBACK_DISPUTE','asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL')
              and not private.asaas_dispute_resolved(e.charge_id,e.received_at))
          )
      )
      and p.eligible_at<=now() and private.store_payout_sendable(sa,p)
      and p.amount_cents<=least(v_cap,v_available)
      and s.active and s.parent_store_id is null and s.payout_method='pix'
      and snapshot.destination_sha256=encode(extensions.digest(private.store_advance_snapshot(p.sale_id,s)::text,'sha256'),'hex')
      and not exists (select 1 from private.dual_approvals q where q.action='advance' and q.object_id=p.id)
      and not exists (select 1 from private.store_pix_changes c where c.store_id=s.id and c.activated_at is null and c.contested_at is null)
    order by sa.id
    limit 20 for update of sa skip locked
  loop
    exit when v_claimed>=5;
    select * into v_payout from public.store_payouts p
    where p.id=v_candidate.id and p.status='awaiting_approval' and p.amount_cents<=v_available
    for update of p skip locked;
    if not found then continue; end if;

    select * into v_store from public.stores s where s.id=v_candidate.store_id
      and s.active and s.parent_store_id is null and s.payout_method='pix' for share of s skip locked;
    if not found then continue; end if;

    if (
      (v_store.payout_pix_key_type in ('CPF','CNPJ')
        and v_store.payout_destination=private.store_pix_holder_document(v_store))
      or exists (
        select 1 from private.store_pix_changes c where c.store_id=v_store.id
        and c.pix_key_type=v_store.payout_pix_key_type and c.pix_key=v_store.payout_destination
        and c.checked_at is not null and c.activated_at is not null
      )
    ) is not true then continue; end if;

    update public.store_payouts p
    set status='processing',approved_at=now(),processing_started_at=now(),attempts=p.attempts+1,last_error_code=null
    from private.advance_destination_snapshots snapshot
    where p.id=v_payout.id and snapshot.payout_id=p.id
      and snapshot.destination_sha256=encode(extensions.digest(private.store_advance_snapshot(p.sale_id,v_store)::text,'sha256'),'hex')
      and not exists (select 1 from private.dual_approvals q where q.action='advance' and q.object_id=p.id)
      and not exists (select 1 from private.store_pix_changes c where c.store_id=v_store.id and c.activated_at is null and c.contested_at is null);
    if not found then continue; end if;

    update private.advance_destination_snapshots set claimed_automatically=true where payout_id=v_payout.id;
    v_available:=v_available-v_payout.amount_cents;
    v_claimed:=v_claimed+1;
    insert into public.audit_events(store_id,event_type,details)
    values(v_payout.store_id,'payout.advance_auto_approved',
      jsonb_build_object('payout_id',v_payout.id,'sale_id',v_payout.sale_id,'amount_cents',v_payout.amount_cents));
    return query select v_payout.id,v_payout.store_id,v_payout.amount_cents,v_store.payout_method,
      v_store.payout_destination,v_store.payout_pix_key_type,v_store.name,v_candidate.protocol,v_payout.source,null::integer,v_payout.key_generation;
  end loop;
end;
$$;

revoke all on function private.capture_advance_destination() from public,anon,authenticated,service_role;
revoke all on function public.set_payout_auto_limit(bigint),public.claim_automatic_store_advances(bigint,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.set_payout_auto_limit(bigint) to authenticated;
grant execute on function public.claim_automatic_store_advances(bigint,timestamptz) to service_role;

create or replace function private.recheck_retried_advance_approval()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_review private.dual_approvals; v_store public.stores; v_sha text;
begin
  if new.source<>'advance' then return new; end if;
  if exists(select 1 from private.advance_destination_snapshots snap
    where snap.payout_id=new.id and snap.claimed_automatically) then
    new.status:='awaiting_approval';
    new.approved_by:=null;
    new.approved_at:=null;
    update private.advance_destination_snapshots set claimed_automatically=false where payout_id=new.id;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(new.store_id,(select auth.uid()),'payout.advance_requires_new_approval',
      jsonb_build_object('payout_id',new.id,'reason','automatic_transfer_failed'));
    return new;
  end if;
  select * into v_review from private.dual_approvals where action='advance' and store_id=new.store_id
    and object_id=new.id and approved_at is not null order by approved_at desc,id desc limit 1;
  if not found then return new; end if;
  select * into strict v_store from public.stores where id=new.store_id for share;
  v_sha:=encode(extensions.digest(jsonb_build_object('sale_id',new.sale_id,'method',v_store.payout_method,
    'destination',v_store.payout_destination,'key_type',v_store.payout_pix_key_type)::text,'sha256'),'hex');
  if v_review.snapshot_sha256 is distinct from v_sha or v_review.amount_cents is distinct from new.amount_cents then
    new.status:='awaiting_approval';
    new.batch_id:=null;
    new.approved_by:=null;
    new.approved_at:=null;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(new.store_id,(select auth.uid()),'payout.advance_requires_new_approval',
      jsonb_build_object('payout_id',new.id,'previous_approval_id',v_review.id));
  end if;
  return new;
end;
$$;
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
  if not found or v_payout.status <> 'failed' then
    raise exception 'payout cannot be retried' using errcode = '22023';
  end if;
  if v_payout.batch_id is not null then
    select * into v_batch from public.store_payout_batches where id = v_payout.batch_id for update;
    if v_batch.status = 'failed' then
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
      key_generation = key_generation + case when v_payout.status = 'failed'
        and v_payout.last_error_code is distinct from 'asaas_transfer_absence_confirmed' then 1 else 0 end
  where id = v_payout.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested', jsonb_build_object('payout_id', v_payout.id, 'previous_status', v_payout.status));
end;
$$;
