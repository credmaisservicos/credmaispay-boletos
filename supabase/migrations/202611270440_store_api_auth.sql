create table private.api_rate_plans (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  per_key_minute integer not null check (per_key_minute>0),
  per_origin_minute integer not null check (per_origin_minute>0),
  per_unit_day integer not null check (per_unit_day>0)
);
alter table private.api_keys add column plan_code text references private.api_rate_plans(code);

create table private.store_api_runtime (
  singleton boolean primary key default true check (singleton),
  environment text check (environment in ('test','live'))
);
insert into private.store_api_runtime default values;

create table private.api_request_buckets (
  kind text not null check (kind in ('key','origin','unit')),
  subject text not null check (length(subject) between 1 and 110),
  bucket_started timestamptz not null,
  hits integer not null default 1 check (hits>0),
  primary key(kind,subject,bucket_started)
);
create index api_request_buckets_expiry_idx on private.api_request_buckets(kind,bucket_started);
alter table private.api_rate_plans enable row level security;
alter table private.store_api_runtime enable row level security;
alter table private.api_request_buckets enable row level security;
revoke all on private.api_rate_plans,private.store_api_runtime,private.api_request_buckets from public,anon,authenticated,service_role;

create function private.consume_store_api_bucket(p_kind text,p_subject text,p_bucket timestamptz,p_limit integer)
returns boolean language sql volatile set search_path='' as $$
  with consumed as (
    insert into private.api_request_buckets as b(kind,subject,bucket_started) values(p_kind,p_subject,p_bucket)
    on conflict(kind,subject,bucket_started) do update set hits=b.hits+1 where b.hits<p_limit returning 1
  ) select exists(select 1 from consumed);
$$;

create function public.authorize_store_api_request(p_key_hash text,p_origin_hash text,p_environment text,p_scope text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_key private.api_keys;
  v_plan private.api_rate_plans;
  v_now timestamptz:=statement_timestamp();
  v_minute timestamptz:=date_trunc('minute',v_now);
  v_unit_day timestamp:=date_trunc('day',v_now at time zone 'America/Sao_Paulo');
  v_unit text;
  v_retry integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_key_hash is null or p_key_hash !~ '^[a-f0-9]{64}$' or p_environment is null or p_environment not in ('live','test') then
    return '{"result":"unauthorized"}'::jsonb;
  end if;
  if not exists(select 1 from private.store_api_runtime r where r.singleton and r.environment=p_environment) then
    return '{"result":"unavailable"}'::jsonb;
  end if;
  if p_origin_hash is null or p_origin_hash !~ '^[a-f0-9]{64}$' then return '{"result":"unavailable"}'::jsonb; end if;
  select k.* into v_key from private.api_keys k join public.stores s on s.id=k.store_id and s.active
  where k.key_hash=decode(p_key_hash,'hex') and k.environment=p_environment and k.revoked_at is null
  for update of k;
  if not found then return '{"result":"unauthorized"}'::jsonb; end if;
  if p_scope is null or not p_scope=any(v_key.scopes) or coalesce(private.store_is_blocked(v_key.store_id),true) then
    return '{"result":"forbidden"}'::jsonb;
  end if;
  select * into v_plan from private.api_rate_plans where code=v_key.plan_code;
  if not found then return '{"result":"unavailable"}'::jsonb; end if;
  v_unit:=v_key.store_id::text||':'||p_environment;

  begin
    v_retry:=greatest(1,ceil(extract(epoch from v_minute+interval '1 minute'-v_now)))::integer;
    if not private.consume_store_api_bucket('key',v_key.id::text,v_minute,v_plan.per_key_minute) then
      raise exception 'request rate exceeded' using errcode='P4290';
    end if;
    if not private.consume_store_api_bucket('origin',v_unit||':'||p_origin_hash,v_minute,v_plan.per_origin_minute) then
      raise exception 'request rate exceeded' using errcode='P4290';
    end if;
    v_retry:=greatest(1,ceil(extract(epoch from ((v_unit_day+interval '1 day') at time zone 'America/Sao_Paulo')-v_now)))::integer;
    if not private.consume_store_api_bucket('unit',v_unit,v_unit_day at time zone 'America/Sao_Paulo',v_plan.per_unit_day) then
      raise exception 'unit request volume exceeded' using errcode='P4290';
    end if;
  exception when sqlstate 'P4290' then
    return jsonb_build_object('result','limited','retry_after',v_retry);
  end;

  update private.api_keys set last_used_at=greatest(last_used_at,v_now) where id=v_key.id;
  return jsonb_build_object('result','ok','store_id',v_key.store_id,'key_id',v_key.id);
end;
$$;

create function public.purge_store_api_request_buckets()
returns integer language plpgsql security definer set search_path='' as $$
declare v_removed integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  with expired as (
    select b.kind,b.subject,b.bucket_started from private.api_request_buckets b
    where (b.kind in ('key','origin') and b.bucket_started<now()-interval '48 hours')
      or (b.kind='unit' and b.bucket_started<now()-interval '62 days')
    order by b.bucket_started limit 5000 for update skip locked
  )
  delete from private.api_request_buckets b using expired e
    where (b.kind,b.subject,b.bucket_started)=(e.kind,e.subject,e.bucket_started);
  get diagnostics v_removed=row_count;
  return v_removed;
end;
$$;

revoke all on function private.consume_store_api_bucket(text,text,timestamptz,integer),
  public.authorize_store_api_request(text,text,text,text),public.purge_store_api_request_buckets() from public,anon,authenticated,service_role;
grant execute on function public.authorize_store_api_request(text,text,text,text),public.purge_store_api_request_buckets() to service_role;
notify pgrst,'reload schema';
