alter table public.platform_settings add column dual_approval_limit_cents bigint
  check (dual_approval_limit_cents between 0 and 99999999999);

create table private.dual_approvals (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  object_id uuid not null,
  store_id uuid not null references public.stores(id),
  amount_cents bigint not null check (amount_cents>=0),
  snapshot_sha256 text not null check (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  requested_by uuid not null,
  requested_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  invalidated_at timestamptz,
  check (approved_by is distinct from requested_by and (approved_at is null)=(approved_by is null)),
  check (approved_at is null or invalidated_at is null)
);
alter table private.dual_approvals enable row level security;
revoke all on private.dual_approvals from public,anon,authenticated,service_role;
create unique index dual_approvals_pending_unique on private.dual_approvals(action,object_id)
  where approved_at is null and invalidated_at is null;

create function public.set_dual_approval_limit(p_limit_cents bigint)
returns void language plpgsql security definer set search_path='' as $$
declare v_old bigint;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_limit_cents<0 or p_limit_cents>99999999999 then raise exception 'invalid approval limit' using errcode='22023'; end if;
  select dual_approval_limit_cents into strict v_old from public.platform_settings where singleton for update;
  if v_old is not distinct from p_limit_cents then return; end if;
  update public.platform_settings set dual_approval_limit_cents=p_limit_cents where singleton;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'finance.dual_approval_limit_changed',
    jsonb_build_object('before_cents',v_old,'after_cents',p_limit_cents));
end;
$$;

-- The caller locks its business object before evaluating the approval and applies it in the same transaction.
create function private.review_dual_approval(p_action text,p_object uuid,p_store uuid,p_amount bigint,p_snapshot jsonb)
returns text language plpgsql set search_path='' as $$
declare
  v_limit bigint;
  v_pending private.dual_approvals;
  v_actor uuid:=(select auth.uid());
  v_sha text:=encode(extensions.digest(p_snapshot::text,'sha256'),'hex');
begin
  select * into v_pending from private.dual_approvals where action=p_action and object_id=p_object
    and approved_at is null and invalidated_at is null for update;
  if not found then
    select dual_approval_limit_cents into strict v_limit from public.platform_settings where singleton for share;
    if (v_limit is null or p_amount<=v_limit) and not exists(
      select 1 from private.dual_approvals where action=p_action and object_id=p_object and invalidated_at is not null
    ) then return 'approved'; end if;
    insert into private.dual_approvals(action,object_id,store_id,amount_cents,snapshot_sha256,requested_by)
    values(p_action,p_object,p_store,p_amount,v_sha,v_actor) returning * into v_pending;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,v_actor,'finance.dual_approval_requested',
      jsonb_build_object('request_id',v_pending.id,'action',p_action,'object_id',p_object,'amount_cents',p_amount));
    return 'awaiting_second';
  end if;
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
revoke all on function private.review_dual_approval(text,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;

create function public.pending_advance_approvals(p_payout_ids uuid[])
returns table(payout_id uuid,requested_by uuid)
language sql stable security definer set search_path='' as $$
  select q.object_id,q.requested_by from private.dual_approvals q
  join public.store_payouts p on p.id=q.object_id and p.status='awaiting_approval'
  where q.action='advance' and q.approved_at is null and q.invalidated_at is null
    and cardinality(p_payout_ids)<=100 and q.object_id=any(p_payout_ids) and (select private.operator_can('finance'));
$$;

drop function public.approve_store_advance(uuid);
create function public.approve_store_advance(p_payout_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_payout public.store_payouts; v_sale public.sales; v_store public.stores; v_review text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select s.* into v_sale from public.store_payouts p join public.sales s on s.id=p.sale_id
    where p.id=p_payout_id and p.source='advance' for update of s;
  if not found then raise exception 'advance not awaiting approval' using errcode='22023'; end if;
  if v_sale.status not in ('active','paid') or (v_sale.entry_cents>0 and v_sale.entry_status is distinct from 'paid') then
    raise exception 'advance not eligible' using errcode='22023';
  end if;
  select * into v_payout from public.store_payouts
    where id=p_payout_id and source='advance' and status='awaiting_approval' for update;
  if not found then raise exception 'advance not awaiting approval' using errcode='22023'; end if;
  select * into strict v_store from public.stores where id=v_payout.store_id for share;

  v_review:=private.review_dual_approval('advance',v_payout.id,v_payout.store_id,v_payout.amount_cents,jsonb_build_object(
    'sale_id',v_sale.id,'method',v_store.payout_method,'destination',v_store.payout_destination,'key_type',v_store.payout_pix_key_type));
  if v_review<>'approved' then return v_review; end if;
  update public.store_payouts set status='pending',approved_at=now(),approved_by=(select auth.uid()) where id=v_payout.id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_payout.store_id,(select auth.uid()),'payout.advance_approved',
    jsonb_build_object('payout_id',v_payout.id,'sale_id',v_payout.sale_id,'amount_cents',v_payout.amount_cents));
  return 'approved';
end;
$$;

revoke all on function public.approve_store_advance(uuid),public.pending_advance_approvals(uuid[]),
  public.set_dual_approval_limit(bigint) from public,anon,authenticated,service_role;
grant execute on function public.approve_store_advance(uuid),public.pending_advance_approvals(uuid[]),
  public.set_dual_approval_limit(bigint) to authenticated;
notify pgrst,'reload schema';
