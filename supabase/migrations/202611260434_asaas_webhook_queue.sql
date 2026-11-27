alter table public.asaas_webhook_log add column queued_at timestamptz;

create table private.asaas_webhook_queue (
  sequence_no bigint generated always as identity primary key,
  event_id text not null unique references public.asaas_webhook_log(event_id),
  environment text not null check (environment in ('production','sandbox')),
  family text not null check (family in ('payment','transfer','instruction','authorization')),
  remote_id text not null,
  contract_id text,
  next_attempt_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 0,
  lease_id uuid,
  lease_until timestamptz
);
alter table private.asaas_webhook_queue enable row level security;
create policy asaas_webhook_queue_function_access on private.asaas_webhook_queue for all to anon, authenticated
  using (false) with check (false);
revoke all on private.asaas_webhook_queue from public, anon, authenticated, service_role;
create index asaas_webhook_queue_head_idx on private.asaas_webhook_queue(environment,family,remote_id,sequence_no);
create index asaas_webhook_queue_ready_idx on private.asaas_webhook_queue(environment,next_attempt_at,sequence_no);

create function public.enqueue_asaas_webhook(p_environment text,p_event_id text,p_event_type text,p_remote_id text,p_contract_id text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_event public.asaas_webhook_log;
  v_family text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  v_family := case
    when left(p_event_type,8)='PAYMENT_' then 'payment'
    when left(p_event_type,9)='TRANSFER_' then 'transfer'
    when p_event_type like 'PIX\_AUTOMATIC\_RECURRING\_PAYMENT\_INSTRUCTION\_%' then 'instruction'
    when p_event_type like 'PIX\_AUTOMATIC\_RECURRING\_AUTHORIZATION\_%' then 'authorization'
  end;
  if p_environment is null or p_environment not in ('production','sandbox') or p_event_id is null
    or length(p_event_id) not between length(p_environment)+2 and 200 or split_part(p_event_id,':',1)<>p_environment
    or p_event_type is null or p_event_type !~ '^[A-Z][A-Z_0-9]{0,199}$' or v_family is null
    or p_remote_id is null or p_remote_id !~ '^[A-Za-z0-9_-]{1,120}$'
    or (p_contract_id is not null and (v_family<>'authorization' or p_contract_id !~ '^[A-Za-z0-9:_-]{1,100}$')) then
    raise exception 'invalid webhook metadata' using errcode='22023';
  end if;
  -- Keep the accepted order of events for each provider object with concurrent HTTP receipts.
  perform pg_advisory_xact_lock(hashtextextended('asaas-webhook:'||p_environment||':'||v_family||':'||p_remote_id,0));
  insert into public.asaas_webhook_log(event_id,event_type,remote_id,received_at,queued_at)
  values (p_event_id,p_event_type,p_remote_id,clock_timestamp(),clock_timestamp()) on conflict (event_id) do nothing;
  select * into v_event from public.asaas_webhook_log where event_id=p_event_id;
  if v_event.event_type<>p_event_type or v_event.remote_id<>p_remote_id then
    insert into public.asaas_webhook_anomalies(event_id,recorded_event_type,recorded_remote_id,received_event_type,received_remote_id,reason)
    values (p_event_id,v_event.event_type,v_event.remote_id,p_event_type,p_remote_id,'event_id_payload_mismatch')
    on conflict (event_id,received_event_type,received_remote_id,reason) do nothing;
    return 'event_mismatch_review';
  end if;
  if v_event.processed_at is not null then return 'duplicate'; end if;
  update public.asaas_webhook_log set queued_at=clock_timestamp() where event_id=p_event_id and queued_at is null;
  insert into private.asaas_webhook_queue(event_id,environment,family,remote_id,contract_id)
  values (p_event_id,p_environment,v_family,p_remote_id,p_contract_id) on conflict (event_id) do nothing;
  return 'queued';
end;
$$;

create function public.claim_asaas_webhooks(p_environment text,p_limit integer default 4)
returns table(event_id text,lease_id uuid,event_type text,remote_id text,contract_id text,received_at timestamptz,processed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_now timestamptz:=clock_timestamp();
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  return query
    with heads as (
      select q.sequence_no from private.asaas_webhook_queue q
      where q.environment=p_environment and q.next_attempt_at<=v_now and (q.lease_until is null or q.lease_until<=v_now)
        and not exists (select from private.asaas_webhook_queue older where older.environment=q.environment
          and older.family=q.family and older.remote_id=q.remote_id and older.sequence_no<q.sequence_no)
      order by q.sequence_no limit greatest(1,least(coalesce(p_limit,4),10)) for update of q skip locked
    ), taken as (
      update private.asaas_webhook_queue q set lease_id=gen_random_uuid(),lease_until=v_now+interval '5 minutes',attempts=q.attempts+1
      from heads h where q.sequence_no=h.sequence_no returning q.*
    )
    select e.event_id,t.lease_id,e.event_type,e.remote_id,t.contract_id,e.received_at,e.processed_at
    from taken t join public.asaas_webhook_log e on e.event_id=t.event_id order by t.sequence_no;
end;
$$;

-- A valid lease must still own the event when it marks completion or returns it to the queue.
create function public.finish_asaas_webhook(p_event_id text,p_lease_id uuid,p_outcome text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_attempts integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select q.attempts into v_attempts from private.asaas_webhook_queue q where q.event_id=p_event_id and q.lease_id=p_lease_id
    and q.lease_until>clock_timestamp() for update;
  if not found then return false; end if;
  if p_outcome is null then
    update private.asaas_webhook_queue q set lease_id=null,lease_until=null,
      next_attempt_at=clock_timestamp()+make_interval(secs=>15*least(v_attempts,20)) where q.event_id=p_event_id;
  else
    if length(p_outcome) not between 1 and 200 then raise exception 'invalid webhook outcome' using errcode='22023'; end if;
    update public.asaas_webhook_log e set outcome=p_outcome,processed_at=clock_timestamp() where e.event_id=p_event_id and e.processed_at is null;
    delete from private.asaas_webhook_queue q where q.event_id=p_event_id;
  end if;
  return true;
end;
$$;

revoke all on function public.enqueue_asaas_webhook(text,text,text,text,text), public.claim_asaas_webhooks(text,integer),
  public.finish_asaas_webhook(text,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_asaas_webhook(text,text,text,text,text), public.claim_asaas_webhooks(text,integer),
  public.finish_asaas_webhook(text,uuid,text) to service_role;
