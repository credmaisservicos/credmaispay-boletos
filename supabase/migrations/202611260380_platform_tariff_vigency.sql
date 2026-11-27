create table private.platform_tariff_releases (
  approval_id uuid primary key references private.dual_approvals(id),
  effective_on date not null check(isfinite(effective_on)),
  previous_values jsonb not null,
  next_values jsonb not null,
  applied_at timestamptz,
  blocked_at timestamptz,
  blocked_reason text check(blocked_reason in ('terms','changed')),
  check(applied_at is null or blocked_at is null),
  check((blocked_at is null)=(blocked_reason is null))
);
alter table private.platform_tariff_releases enable row level security;
revoke all on private.platform_tariff_releases from public,anon,authenticated,service_role;
create unique index platform_tariff_release_pending on private.platform_tariff_releases ((1))
  where applied_at is null and blocked_at is null;
create unique index platform_tariff_release_history on private.platform_tariff_releases(effective_on)
  where applied_at is not null;

create function private.platform_tariff_keys()
returns text[] language sql immutable set search_path='' as $$
  select array['commission_rate_bps','monthly_fee_cents','setup_fee_cents','trial_days','setup_block_days'];
$$;

create function private.platform_tariff_values()
returns jsonb language sql set search_path='' as $$
  select jsonb_build_object('commission_rate_bps',s.commission_rate_bps,'monthly_fee_cents',s.monthly_fee_cents,
    'setup_fee_cents',s.setup_fee_cents,'trial_days',s.trial_days,'setup_block_days',s.setup_block_days)
  from public.platform_settings s where singleton for update;
$$;

create function private.platform_tariffs_conflict_with_terms(p_before jsonb,p_after jsonb)
returns boolean language plpgsql set search_path='' as $$
begin
  lock table public.store_terms_pilot,public.store_terms_acceptances in share mode;
  return exists(select 1 from public.stores s
    where s.active and (
      (s.commission_rate_bps is null and p_before->'commission_rate_bps' is distinct from p_after->'commission_rate_bps')
      or (s.monthly_fee_cents is null and p_before->'monthly_fee_cents' is distinct from p_after->'monthly_fee_cents')
      or (s.setup_fee_cents is null and p_before->'setup_fee_cents' is distinct from p_after->'setup_fee_cents')
      or p_before->'setup_block_days' is distinct from p_after->'setup_block_days'
    ) and (
      exists(select 1 from public.store_terms_pilot p where p.store_id=s.id and p.enabled)
      or exists(select 1 from public.store_terms_acceptances a where a.store_id=s.id)
    ));
end;
$$;

create function private.request_platform_tariff_release(p_action text,p_after jsonb,p_effective_on date,p_event uuid default null)
returns text language plpgsql set search_path='' as $$
declare
  v_object constant uuid:='00000000-0000-0000-0000-000000000000';
  v_before jsonb;
  v_snapshot jsonb;
  v_request uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.require_settings_confirmation();
  v_before:=private.platform_tariff_values();
  p_after:=v_before||p_after;
  if v_before=p_after then return 'unchanged'; end if;
  if p_effective_on is null or not isfinite(p_effective_on) or p_effective_on<v_today+private.store_terms_change_notice_days() then
    raise exception 'tariff notice requires 30 days' using errcode='22023';
  end if;
  if exists(select 1 from private.platform_tariff_releases r where r.applied_at is null and r.blocked_at is null) then return 'scheduled_exists'; end if;
  if private.platform_tariffs_conflict_with_terms(v_before,p_after) then return 'protected_terms'; end if;
  if exists(select 1 from private.dual_approvals q where q.action=p_action and q.object_id=v_object
    and q.approved_at is null and q.invalidated_at is null) then return 'awaiting_second'; end if;
  v_snapshot:=jsonb_build_object('before',v_before,'after',p_after,'event_id',p_event,'effective_on',p_effective_on);
  insert into private.dual_approvals(action,object_id,amount_cents,snapshot_sha256,requested_by,review_details)
  values(p_action,v_object,0,encode(extensions.digest(v_snapshot::text,'sha256'),'hex'),(select auth.uid()),v_snapshot)
  returning id into v_request;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'finance.dual_approval_requested',v_snapshot||jsonb_build_object('request_id',v_request,'action',p_action));
  return 'awaiting_second';
end;
$$;

drop function public.set_platform_fees(integer,bigint,bigint,integer,integer);
create function public.set_platform_fees(p_commission_rate_bps integer,p_monthly_fee_cents bigint,p_setup_fee_cents bigint,
  p_trial_days integer,p_setup_block_days integer,p_effective_on date default null)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform private.require_settings_confirmation();
  if p_commission_rate_bps is null or p_commission_rate_bps not between 0 and 10000
    or p_monthly_fee_cents is null or p_monthly_fee_cents not between 0 and 10000000
    or p_setup_fee_cents is null or p_setup_fee_cents not between 0 and 10000000
    or p_trial_days is null or p_trial_days not between 0 and 365
    or p_setup_block_days is null or p_setup_block_days not between 0 and 90 then
    raise exception 'invalid fee settings' using errcode='22023';
  end if;
  return private.request_platform_tariff_release('setting:tariffs',jsonb_build_object('commission_rate_bps',p_commission_rate_bps,
    'monthly_fee_cents',p_monthly_fee_cents,'setup_fee_cents',p_setup_fee_cents,'trial_days',p_trial_days,'setup_block_days',p_setup_block_days),p_effective_on);
end;
$$;

alter function public.revert_platform_settings(uuid,text[]) rename to request_revert_platform_settings_before_tariff_vigency;
alter function public.request_revert_platform_settings_before_tariff_vigency(uuid,text[]) set schema private;
create function public.revert_platform_settings(p_event uuid,p_keys text[])
returns text language plpgsql security definer set search_path='' as $$
declare
  v_diff jsonb;
  v_after jsonb;
  v_expected jsonb;
  v_current jsonb;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.require_settings_confirmation();
  if not coalesce(p_keys && private.platform_tariff_keys(),false) then
    return private.request_revert_platform_settings_before_tariff_vigency(p_event,p_keys);
  end if;
  if not (p_keys <@ private.platform_tariff_keys()) or cardinality(p_keys)>5 or array_position(p_keys,null) is not null then
    raise exception 'invalid tariff history selection' using errcode='22023';
  end if;
  select details into strict v_diff from public.security_events where id=p_event and event_type='settings.changed';
  if exists(select 1 from unnest(p_keys) k(key) where not coalesce((v_diff->k.key) ?& array['de','para'],false)) then
    raise exception 'invalid setting history' using errcode='22023';
  end if;
  select jsonb_object_agg(k.key,v_diff->k.key->'de'),jsonb_object_agg(k.key,v_diff->k.key->'para')
    into v_after,v_expected from unnest(p_keys) k(key);
  v_current:=private.settings_values_for_review(null,v_after);
  if v_current is distinct from v_expected then raise exception 'setting changed again' using errcode='55000'; end if;
  return private.request_platform_tariff_release('setting:revert',v_after,v_today+private.store_terms_change_notice_days(),p_event);
end;
$$;

create function private.notify_platform_tariff_release(p_release private.platform_tariff_releases)
returns void language sql set search_path='' as $$
  insert into public.user_notifications(user_id,store_id,event_type,href,details)
  select owners.user_id,s.id,'fee.tariff_scheduled','/loja/mensalidade',jsonb_build_object(
    'approval_id',p_release.approval_id,'effective_on',p_release.effective_on,'store',s.name,
    'commission_from',fees.commission_before,'commission_to',fees.commission_after,
    'monthly_from',fees.monthly_before,'monthly_to',fees.monthly_after,
    'setup_from',fees.setup_before,'setup_to',fees.setup_after,
    'block_days_from',p_release.previous_values->'setup_block_days','block_days_to',p_release.next_values->'setup_block_days')
  from public.stores s
  cross join lateral (select
    coalesce(s.commission_rate_bps,(p_release.previous_values->>'commission_rate_bps')::integer) as commission_before,
    coalesce(s.commission_rate_bps,(p_release.next_values->>'commission_rate_bps')::integer) as commission_after,
    coalesce(s.monthly_fee_cents,(p_release.previous_values->>'monthly_fee_cents')::bigint) as monthly_before,
    coalesce(s.monthly_fee_cents,(p_release.next_values->>'monthly_fee_cents')::bigint) as monthly_after,
    coalesce(s.setup_fee_cents,(p_release.previous_values->>'setup_fee_cents')::bigint) as setup_before,
    coalesce(s.setup_fee_cents,(p_release.next_values->>'setup_fee_cents')::bigint) as setup_after
  ) fees
  cross join lateral (
    select m.user_id from public.user_memberships m where m.active and m.role='store_admin'
      and (m.store_id=s.id or exists(select 1 from public.stores parent where parent.id=s.parent_store_id and parent.id=m.store_id and parent.active))
    union
    select l.user_id from public.store_branch_access l join public.user_memberships m on m.user_id=l.user_id
    where l.store_id=s.id and l.role='store_admin' and m.active and m.role in ('store_admin','store_staff')
  ) owners
  where s.active and ((fees.commission_before,fees.monthly_before,fees.setup_before)
    is distinct from (fees.commission_after,fees.monthly_after,fees.setup_after)
    or p_release.previous_values->'setup_block_days' is distinct from p_release.next_values->'setup_block_days');
$$;

alter function public.approve_financial_settings(uuid) set schema private;
alter function private.approve_financial_settings(uuid) rename to approve_financial_settings_before_tariff_vigency;
create function public.approve_financial_settings(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_request private.dual_approvals;
  v_release private.platform_tariff_releases;
  v_actor uuid:=(select auth.uid());
  v_current jsonb;
  v_snapshot jsonb;
  v_effective_on date;
  v_result text;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.require_settings_confirmation();
  select * into v_request from private.dual_approvals q where q.id=p_id and q.approved_at is null and q.invalidated_at is null;
  if v_request.action is distinct from 'setting:tariffs' and not coalesce(
    v_request.action='setting:revert' and (v_request.review_details->'after' ?| private.platform_tariff_keys()),false) then
    return private.approve_financial_settings_before_tariff_vigency(p_id);
  end if;
  if v_request.requested_by=v_actor then return 'own_request'; end if;
  v_current:=private.platform_tariff_values();
  v_effective_on:=(v_request.review_details->>'effective_on')::date;
  v_snapshot:=v_request.review_details||jsonb_build_object('before',v_current);
  if v_effective_on is null or not isfinite(v_effective_on) or v_effective_on<v_today+private.store_terms_change_notice_days()
    or not exists(select 1 from public.user_memberships m where m.active and m.role='operator' and m.operator_role='admin'
      and m.user_id=v_request.requested_by) then
    update private.dual_approvals set invalidated_at=now() where id=p_id and approved_at is null and invalidated_at is null;
    if found then
      insert into public.audit_events(actor_id,event_type,details)
      values(v_actor,'finance.dual_approval_invalidated',jsonb_build_object('request_id',p_id,'action',v_request.action));
    end if;
    return 'changed';
  end if;
  if exists(select 1 from private.platform_tariff_releases r where r.applied_at is null and r.blocked_at is null) then return 'scheduled_exists'; end if;
  if private.platform_tariffs_conflict_with_terms(v_current,v_snapshot->'after') then return 'protected_terms'; end if;
  v_result:=private.review_dual_approval(v_request.action,v_request.object_id,null,0,v_snapshot,p_id);
  if v_result<>'approved' then return v_result; end if;
  insert into private.platform_tariff_releases(approval_id,effective_on,previous_values,next_values)
  values(p_id,v_effective_on,v_current,v_snapshot->'after') returning * into v_release;
  perform private.notify_platform_tariff_release(v_release);
  insert into public.audit_events(actor_id,event_type,details)
  values(v_actor,'finance.tariff_change_scheduled',v_snapshot||jsonb_build_object('request_id',p_id,'requested_by',v_request.requested_by));
  return 'scheduled';
end;
$$;

create function private.apply_due_platform_tariff(p_on date)
returns text language plpgsql set search_path='' as $$
declare v_current jsonb; v_release private.platform_tariff_releases; v_reason text;
begin
  if not exists(select 1 from private.platform_tariff_releases r where r.effective_on<=p_on
    and r.applied_at is null and r.blocked_at is null) then return 'empty'; end if;
  v_current:=private.platform_tariff_values();
  select * into v_release from private.platform_tariff_releases r where r.effective_on<=p_on
    and r.applied_at is null and r.blocked_at is null for update;
  if not found then return 'empty'; end if;
  if v_current is distinct from v_release.previous_values then v_reason:='changed';
  elsif private.platform_tariffs_conflict_with_terms(v_current,v_release.next_values) then v_reason:='terms'; end if;
  if v_reason is not null then
    update private.platform_tariff_releases set blocked_at=now(),blocked_reason=v_reason where approval_id=v_release.approval_id;
    insert into public.user_notifications(user_id,store_id,event_type,href,details)
    select n.user_id,n.store_id,'fee.tariff_blocked','/loja/mensalidade',
      jsonb_build_object('store',n.details->>'store','effective_on',v_release.effective_on,'approval_id',v_release.approval_id)
    from public.user_notifications n join public.stores s on s.id=n.store_id and s.active
    join public.user_memberships m on m.user_id=n.user_id and m.active
    where n.event_type='fee.tariff_scheduled' and n.details->>'approval_id'=v_release.approval_id::text
      and ((m.role='store_admin' and (m.store_id=s.id or exists(select 1 from public.stores parent where
          parent.id=s.parent_store_id and parent.id=m.store_id and parent.active)))
        or (m.role in ('store_admin','store_staff') and exists(select 1 from public.store_branch_access l
          where l.store_id=s.id and l.user_id=m.user_id and l.role='store_admin')));
    insert into public.audit_events(event_type,details)
    values('finance.tariff_change_blocked',jsonb_build_object('request_id',v_release.approval_id,'reason',v_reason));
    return 'blocked';
  end if;
  update public.platform_settings s set
    commission_rate_bps=(v_release.next_values->>'commission_rate_bps')::integer,
    monthly_fee_cents=(v_release.next_values->>'monthly_fee_cents')::bigint,
    setup_fee_cents=(v_release.next_values->>'setup_fee_cents')::bigint,
    trial_days=(v_release.next_values->>'trial_days')::integer,
    setup_block_days=(v_release.next_values->>'setup_block_days')::integer,
    updated_by=(select q.approved_by from private.dual_approvals q where q.id=v_release.approval_id),updated_at=now()
  where s.singleton;
  update private.platform_tariff_releases set applied_at=now() where approval_id=v_release.approval_id;
  insert into public.audit_events(event_type,details)
  values('finance.tariff_change_applied',jsonb_build_object('request_id',v_release.approval_id,'effective_on',v_release.effective_on,
    'before',v_release.previous_values,'after',v_release.next_values));
  return 'applied';
end;
$$;

create function private.platform_tariff_periods()
returns table(period daterange,monthly_fee_cents bigint,setup_fee_cents bigint)
language sql stable set search_path='' as $$
  with changes as materialized (
    select effective_on,previous_values,next_values from private.platform_tariff_releases where applied_at is not null
  ), timeline as (
    select coalesce((select (c.previous_values->>'monthly_fee_cents')::bigint from changes c order by effective_on limit 1),s.monthly_fee_cents) as monthly,
      coalesce((select (c.previous_values->>'setup_fee_cents')::bigint from changes c order by effective_on limit 1),s.setup_fee_cents) as setup,
      '-infinity'::date as starts from public.platform_settings s where singleton
    union all
    select (c.next_values->>'monthly_fee_cents')::bigint,(c.next_values->>'setup_fee_cents')::bigint,c.effective_on from changes c
  )
  select daterange(starts,lead(starts) over (order by starts),'[)'),monthly,setup from timeline;
$$;

create or replace function public.generate_monthly_fees()
returns integer language plpgsql security definer set search_path='' as $$
declare v_today date:=(now() at time zone 'America/Sao_Paulo')::date; v_setup integer; v_monthly integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform private.apply_due_platform_tariff(v_today);
  insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on)
  select s.id,'setup',s.billing_start_on,coalesce(s.setup_fee_cents,t.setup_fee_cents),s.billing_start_on
  from public.stores s join private.platform_tariff_periods() t on t.period @> s.billing_start_on
  where s.active and s.billing_start_on<=v_today and coalesce(s.setup_fee_cents,t.setup_fee_cents)>0
  on conflict do nothing;
  get diagnostics v_setup=row_count;
  insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on)
  select s.id,'monthly',p.period_start,coalesce(s.monthly_fee_cents,t.monthly_fee_cents),p.period_start
  from public.stores s
  cross join lateral (select (s.billing_start_on+make_interval(months=>k))::date as period_start from generate_series(0,600) k) p
  join private.platform_tariff_periods() t on t.period @> p.period_start
  where s.active and s.billing_start_on<=v_today and p.period_start<=v_today and coalesce(s.monthly_fee_cents,t.monthly_fee_cents)>0
    and (s.monthly_fee_since is null or p.period_start>=s.monthly_fee_since)
  on conflict do nothing;
  get diagnostics v_monthly=row_count;
  return v_setup+v_monthly;
end;
$$;

create function public.platform_tariff_schedule()
returns table(effective_on date,blocked_reason text)
language sql stable security definer set search_path='' as $$
  select r.effective_on,r.blocked_reason
  from private.platform_tariff_releases r join private.dual_approvals q on q.id=r.approval_id
  where (select private.operator_can('admin')) and r.applied_at is null
  order by (r.blocked_at is null) desc,q.approved_at desc limit 1;
$$;

revoke all on function private.platform_tariff_keys(),private.platform_tariff_values(),private.platform_tariffs_conflict_with_terms(jsonb,jsonb),
  private.request_platform_tariff_release(text,jsonb,date,uuid),private.notify_platform_tariff_release(private.platform_tariff_releases),
  private.apply_due_platform_tariff(date),private.platform_tariff_periods(),private.approve_financial_settings_before_tariff_vigency(uuid),
  private.request_revert_platform_settings_before_tariff_vigency(uuid,text[]) from public,anon,authenticated,service_role;
revoke all on function public.approve_financial_settings(uuid),public.revert_platform_settings(uuid,text[]),
  public.set_platform_fees(integer,bigint,bigint,integer,integer,date),public.platform_tariff_schedule() from public,anon,authenticated,service_role;
grant execute on function public.approve_financial_settings(uuid),public.revert_platform_settings(uuid,text[]),
  public.set_platform_fees(integer,bigint,bigint,integer,integer,date),public.platform_tariff_schedule() to authenticated;
notify pgrst,'reload schema';
