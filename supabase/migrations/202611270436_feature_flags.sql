create table public.feature_flags (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{2,63}$'),
  description text not null check (length(btrim(description)) between 3 and 300),
  state text not null default 'off' check (state in ('off','pilot','on')),
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  revision integer not null default 0 check (revision >= 0)
);

create table public.feature_flag_stores (
  flag_key text not null references public.feature_flags(key) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  primary key (flag_key,store_id)
);
create index feature_flag_stores_store_idx on public.feature_flag_stores (store_id,flag_key);
alter table public.feature_flags enable row level security;
alter table public.feature_flag_stores enable row level security;
revoke all on public.feature_flags,public.feature_flag_stores from public,anon,authenticated,service_role;
grant select on public.feature_flags,public.feature_flag_stores to authenticated;

create policy feature_flag_stores_read on public.feature_flag_stores for select to authenticated
  using ((select private.operator_can('admin')) or store_id=(select private.current_store_id()));
create policy feature_flags_read on public.feature_flags for select to authenticated
  using ((select private.operator_can('admin')) or (
    (select private.current_store_id()) is not null and (state='on' or (state='pilot' and exists (
      select 1 from public.feature_flag_stores fs where fs.flag_key=feature_flags.key
        and fs.store_id=(select private.current_store_id())
    )))
  ));

create function private.feature_enabled(p_key text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.feature_flags f
    cross join (select private.current_store_id() as id) u
    where f.key=p_key and u.id is not null and (f.state='on' or (f.state='pilot' and exists (
      select 1 from public.feature_flag_stores fs where fs.flag_key=f.key and fs.store_id=u.id
    )))
  );
$$;

create function public.store_feature_enabled(p_key text,p_store uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select p_store is not null and p_store is not distinct from (select private.current_store_id())
    and private.feature_enabled(p_key);
$$;

alter policy security_events_read on public.security_events using (
  case when event_type='feature_flag.changed' then (select private.operator_can('admin'))
  else ((select private.is_operator()) or (store_id=(select private.current_store_id()) and (select private.is_store_admin()))) end
);
create index security_events_feature_flag_idx on public.security_events ((details->>'key'),created_at desc)
  where event_type='feature_flag.changed';

create function public.operator_set_feature_flag(p_key text,p_state text,p_store_ids uuid[],p_expected_revision integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_flag public.feature_flags;
  v_before uuid[];
  v_units uuid[];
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

  update public.feature_flags set state=p_state,revision=revision+1,updated_at=clock_timestamp() where key=p_key;
  delete from public.feature_flag_stores where flag_key=p_key and store_id<>all(v_units);
  insert into public.feature_flag_stores(flag_key,store_id)
    select p_key,u from unnest(v_units) as t(u) on conflict do nothing;
  insert into public.security_events(actor_id,event_type,details) values ((select auth.uid()),'feature_flag.changed',
    jsonb_build_object('key',p_key,'before',jsonb_build_object('state',v_flag.state,'stores',v_before),
      'after',jsonb_build_object('state',p_state,'stores',v_units),'revision',v_flag.revision+1));
  return true;
end;
$$;

revoke all on function private.feature_enabled(text),public.store_feature_enabled(text,uuid),
  public.operator_set_feature_flag(text,text,uuid[],integer) from public,anon,authenticated,service_role;
grant execute on function public.store_feature_enabled(text,uuid),public.operator_set_feature_flag(text,text,uuid[],integer) to authenticated;
notify pgrst,'reload schema';
