alter table private.product_events
  drop constraint product_events_shape_check,
  add constraint product_events_shape_check check (coalesce(case
    when event in ('import.started','import.completed','import.with_errors') then
      panel='loja' and actor_role in ('store_admin','store_staff')
      and properties->>'kind' in ('customers','products') and properties->>'origin' in ('spreadsheet','json','api','nfe','connector')
      and properties=jsonb_build_object('kind',properties->>'kind','origin',properties->>'origin')
    when event in ('application.started','application.submitted','sale.completed') then
      panel='loja' and actor_role in ('store_admin','store_staff') and properties='{}'::jsonb
    when event='application.abandoned' then
      panel='loja' and actor_role='system' and properties='{}'::jsonb
    when event='analysis.queued' then
      panel='operador' and actor_role in ('store_admin','store_staff') and properties='{}'::jsonb
    when event='analysis.opened' then
      panel='operador' and actor_role='operator' and properties='{}'::jsonb
    when event='analysis.decided' then
      panel='operador' and actor_role in ('operator','system')
      and properties->>'outcome' in ('approved','rejected','needs_information')
      and properties-array['outcome','duration_minutes']='{}'::jsonb
    when event='contract.link_sent' then
      panel='loja' and actor_role='system' and properties='{}'::jsonb
    when event='contract.accepted' then
      ((panel='cliente' and actor_role in ('customer','system')) or (panel='loja' and actor_role in ('store_admin','store_staff')))
      and (not (properties ? 'channel') or properties->>'channel' in ('portal_link','customer_session','counter_verified'))
      and properties-array['channel','duration_minutes']='{}'::jsonb
    else false end, false) and (not (properties ? 'duration_minutes') or
      (jsonb_typeof(properties->'duration_minutes')='number' and properties->>'duration_minutes' ~ '^(0|[1-9][0-9]*)$'
        and properties->'duration_minutes' between '0'::jsonb and '43200'::jsonb)));

-- The operational reference is transient and never copied to product_events.
create table private.product_draft_deadlines (
  application_id uuid primary key,
  store_id uuid not null,
  due_at timestamptz not null,
  foreign key(application_id,store_id) references public.applications(id,store_id) on delete cascade,
  check (isfinite(due_at))
);
create index product_draft_deadlines_due_idx on private.product_draft_deadlines(due_at,application_id);
alter table private.product_draft_deadlines enable row level security;
revoke all on private.product_draft_deadlines from public,anon,authenticated,service_role;

-- The caller holds the application row and the metric flag's shared lock.
create function private.resolve_product_draft_deadline(p_application uuid,p_finished timestamptz)
returns boolean language plpgsql set search_path='' as $$
declare v_draft private.product_draft_deadlines;
begin
  delete from private.product_draft_deadlines d where d.application_id=p_application returning d.* into v_draft;
  if not found or p_finished<v_draft.due_at then return false; end if;
  if v_draft.due_at<((date_trunc('month',p_finished at time zone 'UTC')-interval '12 months') at time zone 'UTC') then
    return false;
  end if;
  insert into private.product_events(occurred_at,event,panel,store_id,actor_role,properties)
  values(v_draft.due_at,'application.abandoned','loja',v_draft.store_id,'system','{}'::jsonb);
  return true;
end;
$$;

create or replace function private.record_application_product_events()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  v_role text;
  v_seen_at timestamptz:=clock_timestamp();
begin
  if tg_op='UPDATE' and old.status='draft' and new.status='submitted' and new.submitted_at is not null
    and exists(select 1 from private.product_draft_deadlines d where d.application_id=new.id) then
    perform 1 from public.feature_flags f where f.key='metricas_de_uso' for share;
    begin
      perform private.resolve_product_draft_deadline(new.id,v_seen_at);
    exception when check_violation then
      -- Preserve the marker for the cron if the destination partition is temporarily missing.
      null;
    end;
  end if;
  if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
  if tg_op='UPDATE' and new.status='in_review' then
    if (select private.operator_can('credit')) then
      perform private.insert_credit_product_event('analysis.opened','operador',new.store_id,'operator');
    end if;
    return null;
  end if;
  v_role:=private.product_event_store_role(new.store_id);
  if v_role is null then return null; end if;
  if tg_op='INSERT' then
    perform 1 from public.feature_flags f where f.key='metricas_de_uso' for share;
    if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
    begin
      insert into private.product_events(event,panel,store_id,actor_role,properties)
      values('application.started','loja',new.store_id,v_role,'{}'::jsonb)
      returning occurred_at into v_seen_at;
      insert into private.product_draft_deadlines(application_id,store_id,due_at)
      values(new.id,new.store_id,v_seen_at+interval '24 hours');
    exception when check_violation then
      -- The draft still saves if its metric cannot be stored.
      return null;
    end;
  elsif new.submitted_at is not null then
    if old.status='draft' then perform private.insert_credit_product_event('application.submitted','loja',new.store_id,v_role); end if;
    perform private.insert_credit_product_event('analysis.queued','operador',new.store_id,v_role);
  end if;
  return null;
end;
$$;

create function public.capture_product_draft_abandonments()
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_now timestamptz:=clock_timestamp();
  v_application uuid;
  v_count integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if not exists(select 1 from private.product_draft_deadlines where due_at<=v_now) then return 0; end if;
  perform 1 from public.feature_flags f where f.key='metricas_de_uso' for share;
  v_now:=clock_timestamp();
  -- Submissions already own the application row. Do not wait on one with the flag locked.
  for v_application in
    select a.id from private.product_draft_deadlines d
    join public.applications a on a.id=d.application_id and a.store_id=d.store_id
    where d.due_at<=v_now order by d.due_at,d.application_id limit 500 for update of a skip locked
  loop
    if private.resolve_product_draft_deadline(v_application,v_now) then v_count:=v_count+1; end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.resolve_product_draft_deadline(uuid,timestamptz),
  public.capture_product_draft_abandonments() from public,anon,authenticated,service_role;
grant execute on function public.capture_product_draft_abandonments() to service_role;

create or replace function public.operator_set_feature_flag(p_key text,p_state text,p_store_ids uuid[],p_expected_revision integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_flag public.feature_flags;
  v_before uuid[];
  v_units uuid[];
  v_changed_at timestamptz;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator admin required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_state is null or p_state not in ('off','pilot','on') or p_store_ids is null
    or (p_state='pilot') is distinct from (cardinality(p_store_ids)>0) then
    raise exception 'rollout state and units do not match' using errcode='22023';
  end if;
  select coalesce(array_agg(distinct u order by u),'{}') into v_units from unnest(p_store_ids) as t(u);
  if cardinality(v_units)<>(select count(*) from public.stores where active and id=any(v_units)) then
    raise exception 'all rollout units must be active' using errcode='22023';
  end if;
  select * into v_flag from public.feature_flags where key=p_key for update;
  if not found or p_expected_revision is distinct from v_flag.revision then
    raise exception 'feature rollout changed' using errcode='P4092';
  end if;
  select coalesce(array_agg(store_id order by store_id),'{}') into v_before from public.feature_flag_stores where flag_key=p_key;
  if v_flag.state=p_state and v_before=v_units then return true; end if;

  v_changed_at:=clock_timestamp();
  if p_key='metricas_de_uso' and p_state<>'on' then
    delete from private.product_draft_deadlines d
    where d.due_at>v_changed_at and (p_state='off' or not (d.store_id=any(v_units)));
  end if;
  update public.feature_flags set state=p_state,revision=revision+1,updated_at=v_changed_at where key=p_key;
  delete from public.feature_flag_stores where flag_key=p_key and store_id<>all(v_units);
  insert into public.feature_flag_stores(flag_key,store_id)
    select p_key,u from unnest(v_units) as t(u) on conflict do nothing;
  insert into public.security_events(actor_id,event_type,details) values ((select auth.uid()),'feature_flag.changed',
    jsonb_build_object('key',p_key,'before',jsonb_build_object('state',v_flag.state,'stores',v_before),
      'after',jsonb_build_object('state',p_state,'stores',v_units),'revision',v_flag.revision+1));
  return true;
end;
$$;

notify pgrst,'reload schema';
