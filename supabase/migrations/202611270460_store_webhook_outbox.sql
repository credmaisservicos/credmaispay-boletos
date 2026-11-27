-- A delivery is bound to one destination and an immutable event. Key material is encrypted by the app.
create table private.store_webhook_endpoints (
  id uuid primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  endpoint_url text not null,
  secret_box text not null check (secret_box ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{86}\.[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  disabled_at timestamptz,
  unique(id,store_id)
);
create unique index store_webhook_active_unit_idx on private.store_webhook_endpoints(store_id) where disabled_at is null;
create index store_webhook_endpoints_unit_idx on private.store_webhook_endpoints(store_id,created_at desc,id);

create table private.store_webhook_deliveries (
  id uuid primary key,
  endpoint_id uuid not null,
  store_id uuid not null,
  event_type text not null check (event_type in ('solicitacao.aprovada','solicitacao.recusada','contrato.aceito','parcela.paga','antecipacao.enviada')),
  event jsonb not null,
  status text not null default 'pending' check (status in ('pending','sending','delivered','failed')),
  attempt integer not null default 0 check (attempt >= 0),
  created_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  expires_at timestamptz not null default (now()+interval '24 hours'),
  lease_id uuid,
  lease_until timestamptz,
  last_status integer check (last_status between 100 and 599),
  last_error text,
  delivered_at timestamptz,
  foreign key(endpoint_id,store_id) references private.store_webhook_endpoints(id,store_id) on delete cascade,
  check ((status='sending') = (lease_id is not null and lease_until is not null))
);
create index store_webhook_pending_idx on private.store_webhook_deliveries(next_attempt_at,id) where status in ('pending','sending');
create index store_webhook_expiry_idx on private.store_webhook_deliveries(expires_at,id) where status in ('pending','sending');
create index store_webhook_delivery_unit_idx on private.store_webhook_deliveries(store_id,created_at desc,id desc);
create index store_webhook_delivery_endpoint_idx on private.store_webhook_deliveries(endpoint_id);
alter table private.store_webhook_endpoints enable row level security;
alter table private.store_webhook_deliveries enable row level security;
revoke all on private.store_webhook_endpoints,private.store_webhook_deliveries from public,anon,authenticated,service_role;

create function private.require_store_webhook_admin(p_store uuid,p_write boolean)
returns void language plpgsql stable set search_path='' as $$
begin
  if p_store is null or (select private.current_store_id()) is distinct from p_store
    or (select auth.uid()) is null or not (select private.is_store_admin()) then
    raise exception 'unit administrator required' using errcode='42501';
  end if;
  if p_write and not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
end;
$$;

create function public.list_store_webhooks(p_store_id uuid)
returns table(id uuid,endpoint_url text,enabled boolean,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_store_webhook_admin(p_store_id,false);
  return query select e.id,e.endpoint_url,e.disabled_at is null,e.created_at from private.store_webhook_endpoints e
    where e.store_id=p_store_id order by (e.disabled_at is null) desc,e.created_at desc,e.id desc limit 10;
end;
$$;

create function public.install_store_webhook(p_store_id uuid,p_request_id uuid,p_url text,p_secret_box text,p_confirmed boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform private.require_store_webhook_admin(p_store_id,true);
  if coalesce(public.store_billing_block(p_store_id),true) then raise exception 'unit is blocked' using errcode='42501'; end if;
  if p_confirmed is distinct from true or p_request_id is null or p_url is null or length(p_url)>2048
    or p_url !~ '^https://[^/?#@[:space:]]+([/?][^#[:space:]]*)?$' or p_url ~ '[[:cntrl:]]'
    or p_secret_box is null or p_secret_box !~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{86}\.[A-Za-z0-9_-]{22}$' then
    raise exception 'invalid or unconfirmed webhook' using errcode='22023';
  end if;
  perform 1 from public.stores where id=p_store_id for update;
  if exists(select 1 from private.store_webhook_endpoints where id=p_request_id and store_id=p_store_id) then return false; end if;
  update private.store_webhook_endpoints set disabled_at=now() where store_id=p_store_id and disabled_at is null;
  insert into private.store_webhook_endpoints(id,store_id,endpoint_url,secret_box) values(p_request_id,p_store_id,p_url,p_secret_box);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,(select auth.uid()),'integration.webhook_created',jsonb_build_object('webhook_id',p_request_id));
  return true;
end;
$$;

create function public.disable_store_webhook(p_store_id uuid,p_endpoint_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform private.require_store_webhook_admin(p_store_id,true);
  perform 1 from public.stores where id=p_store_id for update;
  update private.store_webhook_endpoints set disabled_at=now()
    where id=p_endpoint_id and store_id=p_store_id and disabled_at is null;
  if not found then return exists(select 1 from private.store_webhook_endpoints where id=p_endpoint_id and store_id=p_store_id); end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,(select auth.uid()),'integration.webhook_disabled',jsonb_build_object('webhook_id',p_endpoint_id));
  return true;
end;
$$;

create function private.enqueue_store_webhook(p_store_id uuid,p_type text,p_data jsonb)
returns void language sql security definer set search_path='' as $$
  insert into private.store_webhook_deliveries(id,endpoint_id,store_id,event_type,event)
  select event_id,e.id,e.store_id,p_type,jsonb_build_object('id',event_id,'type',p_type,'unit_id',e.store_id,
    'created_at',now(),'data',p_data)
  from private.store_webhook_endpoints e cross join (select gen_random_uuid() as event_id) v
  where e.store_id=p_store_id and e.disabled_at is null;
$$;

create function private.capture_store_webhook()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  case tg_table_name
    when 'applications' then perform private.enqueue_store_webhook(new.store_id,
      case new.status when 'approved' then 'solicitacao.aprovada' else 'solicitacao.recusada' end,
      jsonb_build_object('application_id',new.id,'protocol',new.protocol));
    when 'sale_contracts' then perform private.enqueue_store_webhook(new.store_id,'contrato.aceito',jsonb_build_object('sale_id',new.sale_id));
    when 'installments' then perform private.enqueue_store_webhook(new.store_id,'parcela.paga',jsonb_build_object('sale_id',new.sale_id,'installment_id',new.id));
    when 'store_payouts' then perform private.enqueue_store_webhook(new.store_id,'antecipacao.enviada',jsonb_build_object('sale_id',new.sale_id,'advance_id',new.id));
  end case;
  return null;
end;
$$;

create trigger applications_store_webhooks after update of status on public.applications
  for each row when (old.status is distinct from new.status and new.status in ('approved','rejected')) execute function private.capture_store_webhook();
create trigger contracts_store_webhooks after update of status on public.sale_contracts
  for each row when (old.status='pending' and new.status='accepted' and new.accepted_at is not null) execute function private.capture_store_webhook();
create trigger installments_store_webhooks after update of status on public.installments
  for each row when (old.status is distinct from 'paid' and new.status='paid') execute function private.capture_store_webhook();
create trigger advances_store_webhooks after update of status on public.store_payouts
  for each row when (new.source='advance' and old.status is distinct from 'completed' and new.status='completed') execute function private.capture_store_webhook();

create function public.list_store_webhook_deliveries(p_store_id uuid)
returns table(delivery_id uuid,event_type text,status text,attempt integer,created_at timestamptz,
  next_attempt_at timestamptz,last_status integer,last_error text,can_retry boolean)
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_store_webhook_admin(p_store_id,false);
  return query select d.id,d.event_type,
    case when d.status='delivered' then 'delivered' when e.disabled_at is not null then 'disabled'
      when d.expires_at<=now() then 'expired' else d.status end,
    d.attempt,d.created_at,d.next_attempt_at,d.last_status,d.last_error,
    e.disabled_at is null and d.status<>'delivered' and (d.status='failed' or d.expires_at<=now())
      and (d.lease_until is null or d.lease_until<=now())
  from private.store_webhook_deliveries d join private.store_webhook_endpoints e on e.id=d.endpoint_id and e.store_id=d.store_id
  where d.store_id=p_store_id order by d.created_at desc,d.id desc limit 100;
end;
$$;

create function public.retry_store_webhook(p_store_id uuid,p_delivery_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform private.require_store_webhook_admin(p_store_id,true);
  if coalesce(public.store_billing_block(p_store_id),true) then raise exception 'unit is blocked' using errcode='42501'; end if;
  update private.store_webhook_deliveries d set status='pending',attempt=0,lease_id=null,lease_until=null,
    expires_at=now()+interval '24 hours',next_attempt_at=now()
  from private.store_webhook_endpoints e where d.store_id=p_store_id and d.id=p_delivery_id and e.id=d.endpoint_id
    and e.disabled_at is null and d.status<>'delivered' and (d.status='failed' or d.expires_at<=now())
    and (d.lease_until is null or d.lease_until<=now());
  if not found then return false; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,(select auth.uid()),'integration.webhook_retried',jsonb_build_object('delivery_id',p_delivery_id));
  return true;
end;
$$;

create function public.claim_store_webhooks(p_limit integer default 10)
returns table(delivery_id uuid,lease_id uuid,store_id uuid,endpoint_id uuid,endpoint_url text,secret_box text,event jsonb)
language plpgsql security definer set search_path='' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  with expired as (
    select d.id from private.store_webhook_deliveries d where d.status in ('pending','sending')
      and d.expires_at<=now() and (d.lease_until is null or d.lease_until<=now())
    order by d.expires_at,d.id limit 100 for update skip locked
  ) update private.store_webhook_deliveries d set status='failed',lease_id=null,lease_until=null,last_error='expired'
    from expired where d.id=expired.id;
  return query with due as (
    select d.id from private.store_webhook_deliveries d join private.store_webhook_endpoints e on e.id=d.endpoint_id and e.store_id=d.store_id
    where e.disabled_at is null and d.status in ('pending','sending') and d.next_attempt_at<=now()
      and d.expires_at>now() and (d.lease_until is null or d.lease_until<=now())
    order by d.next_attempt_at,d.id limit greatest(1,least(coalesce(p_limit,10),20)) for update of d skip locked
  ), claimed as (
    update private.store_webhook_deliveries d set status='sending',attempt=d.attempt+1,lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    from due where d.id=due.id returning d.*
  ) select c.id,c.lease_id,c.store_id,c.endpoint_id,e.endpoint_url,e.secret_box,c.event
    from claimed c join private.store_webhook_endpoints e on e.id=c.endpoint_id and e.store_id=c.store_id;
end;
$$;

create function public.finish_store_webhook(p_delivery_id uuid,p_lease_id uuid,p_http_status integer,p_error text)
returns boolean language plpgsql security definer set search_path='' as $$
declare row_status private.store_webhook_deliveries; delay interval; succeeded boolean;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  succeeded:=p_error is null and coalesce(p_http_status between 200 and 299,false);
  if not succeeded and (p_error is null or p_error not in ('invalid_destination','dns_failed','invalid_secret','timeout','connection_failed','response_too_large','remote_rejected')) then
    raise exception 'invalid webhook result' using errcode='22023';
  end if;
  select d.* into row_status from private.store_webhook_deliveries d where d.id=p_delivery_id and d.lease_id=p_lease_id
    and d.status='sending' and d.lease_until>now() for update;
  if not found then return false; end if;
  delay:=(array[interval '1 minute',interval '5 minutes',interval '15 minutes',interval '1 hour',interval '3 hours',interval '6 hours',interval '12 hours'])[row_status.attempt];
  update private.store_webhook_deliveries d set lease_id=null,lease_until=null,last_status=p_http_status,last_error=p_error,
    status=case when succeeded then 'delivered' when p_error in ('invalid_destination','invalid_secret') or delay is null or now()+delay>=d.expires_at then 'failed' else 'pending' end,
    next_attempt_at=coalesce(now()+delay,now()),delivered_at=case when succeeded then now() end
    where d.id=row_status.id;
  return true;
end;
$$;

revoke all on function private.require_store_webhook_admin(uuid,boolean),private.enqueue_store_webhook(uuid,text,jsonb),private.capture_store_webhook(),
  public.list_store_webhooks(uuid),public.install_store_webhook(uuid,uuid,text,text,boolean),public.disable_store_webhook(uuid,uuid),
  public.list_store_webhook_deliveries(uuid),public.retry_store_webhook(uuid,uuid),public.claim_store_webhooks(integer),public.finish_store_webhook(uuid,uuid,integer,text)
  from public,anon,authenticated,service_role;
grant execute on function public.list_store_webhooks(uuid),public.install_store_webhook(uuid,uuid,text,text,boolean),public.disable_store_webhook(uuid,uuid),
  public.list_store_webhook_deliveries(uuid),public.retry_store_webhook(uuid,uuid) to authenticated;
grant execute on function public.claim_store_webhooks(integer),public.finish_store_webhook(uuid,uuid,integer,text) to service_role;
notify pgrst,'reload schema';
