create index store_signup_requests_reviewed_store_idx on public.store_signup_requests(store_id,reviewed_at)
  where status='approved' and store_id is not null;
create index applications_store_submitted_idx on public.applications(store_id,submitted_at)
  where submitted_at is not null;
create index store_onboarding_idle_audit_idx on public.audit_events(store_id)
  where event_type='store.onboarding_idle';

do $$
declare v_prior_check text;
begin
  select pg_get_expr(conbin,conrelid) into strict v_prior_check from pg_constraint
  where conrelid='public.user_notifications'::regclass and conname='user_notifications_event_type_check' and contype='c';
  alter table public.user_notifications drop constraint user_notifications_event_type_check;
  execute format('alter table public.user_notifications add constraint user_notifications_event_type_check check ((%s) or event_type=%L)',
    v_prior_check,'store.onboarding_idle');
end;
$$;

create function private.store_onboarding_progress(p_store_id uuid)
returns table(credentialed_at timestamptz,first_application_at timestamptz,first_sale_at timestamptz,last_progress_at timestamptz)
language sql stable set search_path='' as $$
  select progress.credentialed_at,submissions.first_at,sales.first_at,
    case when progress.credentialed_at is not null then greatest(progress.credentialed_at,submissions.last_at) end
  from public.stores s
  left join public.store_terms_pilot pilot on pilot.store_id=s.id and pilot.enabled
  left join lateral (
    select min(a.accepted_at) as first_at from public.store_terms_acceptances a where a.store_id=s.id
  ) accepted on true
  left join lateral (
    select min(c.reviewed_at) as first_at from public.store_signup_requests c where c.store_id=s.id and c.status='approved'
  ) registration on true
  left join lateral (
    select min(e.created_at) as first_at from public.audit_events e where e.store_id=s.id and e.event_type='store.created'
  ) creation on true
  cross join lateral (
    select case when pilot.enabled then accepted.first_at else coalesce(accepted.first_at,registration.first_at,creation.first_at) end
      as credentialed_at
  ) progress
  left join lateral (
    select min(a.submitted_at) as first_at,max(a.submitted_at) as last_at
    from public.applications a where a.store_id=s.id and a.submitted_at is not null
  ) submissions on true
  left join lateral (select min(sale.created_at) as first_at from public.sales sale where sale.store_id=s.id) sales on true
  where s.id=p_store_id;
$$;

create function public.operator_store_onboarding_status(p_store_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'mfa_verified',exists(
      select 1 from auth.users u join public.user_memberships m on m.user_id=u.id and m.active
      join auth.mfa_factors factor on factor.user_id=u.id and factor.status='verified'
      where m.role in ('store_admin','store_staff')
        and nullif(lower(btrim(u.email)),'')=nullif(lower(btrim(s.responsible_email)),'') and (
        (m.role='store_admin' and m.store_id=s.id)
        or exists(select 1 from public.store_branch_access b where b.user_id=u.id and b.store_id=s.id and b.role='store_admin')
        or (m.role='store_admin' and m.store_id=s.parent_store_id and exists(
          select 1 from private.store_network_admins n join public.stores parent on parent.id=n.store_id and parent.active
          where n.store_id=s.parent_store_id and n.user_id=u.id
        ))
      )
    ),
    'payout_verified',private.store_payout_identity_verified(s.id),
    'credentialed_at',progress.credentialed_at,'first_application_at',progress.first_application_at,'first_sale_at',progress.first_sale_at,
    'idle',s.active and progress.first_sale_at is null and coalesce(progress.last_progress_at<=now()-interval '7 days',false)
  )
  from public.stores s cross join lateral private.store_onboarding_progress(s.id) progress
  where s.id=p_store_id and (select private.is_operator());
$$;

create function public.notify_idle_store_onboarding()
returns integer language plpgsql security definer set search_path='' as $$
declare v_store record; v_count integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('idle_store_onboarding',0)) then return 0; end if;
  if not exists(select 1 from public.user_memberships m where m.role='operator' and m.active and m.operator_role='admin') then return 0; end if;
  for v_store in
    select s.id,s.name,progress.last_progress_at
    from public.stores s cross join lateral private.store_onboarding_progress(s.id) progress
    where s.active and s.created_at<=now()-interval '7 days' and progress.first_sale_at is null
      and progress.last_progress_at<=now()-interval '7 days'
      and not exists (
        select 1 from public.audit_events e where e.store_id=s.id and e.event_type='store.onboarding_idle'
          and e.details->'last_progress_at'=to_jsonb(progress.last_progress_at)
      )
    order by progress.last_progress_at,s.id limit 100
  loop
    perform private.notify_operator_admins(v_store.id,null,null,'store.onboarding_idle',
      '/operador/lojas/'||v_store.id||'?aba=config',jsonb_build_object('store',v_store.name));
    insert into public.audit_events(store_id,event_type,details)
    values(v_store.id,'store.onboarding_idle',jsonb_build_object('last_progress_at',v_store.last_progress_at));
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.store_onboarding_progress(uuid),public.operator_store_onboarding_status(uuid),
  public.notify_idle_store_onboarding() from public,anon,authenticated,service_role;
grant execute on function public.operator_store_onboarding_status(uuid) to authenticated;
grant execute on function public.notify_idle_store_onboarding() to service_role;
