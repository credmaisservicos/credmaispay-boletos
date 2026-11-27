create table private.network_customer_transfers (
  id uuid primary key default gen_random_uuid(),
  matrix_id uuid not null references public.stores(id),
  source_store_id uuid not null references public.stores(id),
  destination_store_id uuid not null references public.stores(id),
  source_customer_id uuid not null,
  destination_customer_id uuid,
  requested_by uuid not null references auth.users(id),
  status text not null default 'awaiting_consent' check(status in ('awaiting_consent','consented','declined','completed','cancelled')),
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  consented_at timestamptz,
  consent_version integer check(consent_version=1),
  consent_session_id uuid,
  completed_at timestamptz,
  constraint network_customer_transfer_source_fk foreign key(source_customer_id,source_store_id)
    references public.customers(id,store_id) on delete cascade,
  constraint network_customer_transfer_destination_fk foreign key(destination_customer_id,destination_store_id)
    references public.customers(id,store_id) on delete set null(destination_customer_id),
  check (source_store_id<>destination_store_id and source_store_id<>matrix_id and destination_store_id<>matrix_id),
  check ((consented_at is null)=(consent_session_id is null) and (consented_at is null)=(consent_version is null)),
  check (status not in ('consented','completed') or consented_at is not null),
  check ((status='completed')=(completed_at is not null))
);
alter table private.network_customer_transfers enable row level security;
revoke all on private.network_customer_transfers from public,anon,authenticated,service_role;
create unique index network_customer_transfer_open_idx on private.network_customer_transfers(source_customer_id)
  where status in ('awaiting_consent','consented');
create index network_customer_transfer_source_idx on private.network_customer_transfers(source_customer_id,requested_at desc);
create index network_customer_transfer_destination_idx on private.network_customer_transfers(destination_customer_id)
  where destination_customer_id is not null;

create function private.customer_transfer_matrix()
returns uuid language sql stable security definer set search_path='' as $$
  select m.id from public.stores s join public.stores m on m.id=s.parent_store_id and m.active
  where s.id=(select private.current_store_id()) and s.active and m.id=(select private.network_root_id())
    and (select private.store_can('clientes_editar'));
$$;

create function public.store_customer_transfer_options(p_customer_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_matrix uuid:=(select private.customer_transfer_matrix()); v_source uuid:=(select private.current_store_id());
  v_customer public.customers; v_latest jsonb; v_branches jsonb;
begin
  if v_matrix is null then return null; end if;
  select * into v_customer from public.customers where id=p_customer_id and store_id=v_source;
  if not found then return null; end if;
  select jsonb_build_object('id',t.id,'destination_name',concat_ws(' · ',s.name,nullif(s.neighborhood,'')),
    'status',t.status,'requested_at',t.requested_at,'consented_at',t.consented_at,'completed_at',t.completed_at,
    'duplicate', coalesce(t.status='consented' and s.active and s.parent_store_id=v_matrix
      and exists(select 1 from public.customers d where d.store_id=s.id and d.cpf=v_customer.cpf),false),
    'available',coalesce(s.active and s.parent_store_id=v_matrix,false)) into v_latest
  from private.network_customer_transfers t join public.stores s on s.id=t.destination_store_id
  where t.source_customer_id=p_customer_id and t.matrix_id=v_matrix and t.source_store_id=v_source
  order by (t.status in ('awaiting_consent','consented')) desc,t.requested_at desc,t.id limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',concat_ws(' · ',s.name,nullif(s.neighborhood,''))) order by s.name,s.id),'[]'::jsonb)
  into v_branches from public.stores s where s.parent_store_id=v_matrix and s.active and s.id<>v_source;
  return jsonb_build_object('latest',v_latest,'branches',v_branches,'source_available',
    v_customer.archived_at is null and v_customer.full_name<>'Titular anonimizado');
end;
$$;

create function public.request_store_customer_transfer(p_customer_id uuid,p_destination_store_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_source uuid:=(select private.current_store_id()); v_matrix uuid:=(select private.customer_transfer_matrix());
  v_customer public.customers; v_previous private.network_customer_transfers; v_id uuid;
begin
  if v_matrix is null then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  perform 1 from public.stores where id=v_matrix and active for share;
  if not found or v_matrix is distinct from (select private.customer_transfer_matrix()) then
    raise exception 'network customer transfer denied' using errcode='42501';
  end if;
  perform 1 from public.stores where id=v_source and parent_store_id=v_matrix and active for share;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  perform 1 from public.stores where id=p_destination_store_id and id<>v_source and parent_store_id=v_matrix and active for share;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  select * into v_customer from public.customers where id=p_customer_id and store_id=v_source and archived_at is null
    and full_name<>'Titular anonimizado' for update;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;

  select * into v_previous from private.network_customer_transfers where source_customer_id=v_customer.id
    and status in ('awaiting_consent','consented') for update;
  if found then
    return case when v_previous.destination_store_id=p_destination_store_id and v_previous.matrix_id=v_matrix then 'requested' else 'pending' end;
  end if;
  insert into private.network_customer_transfers(matrix_id,source_store_id,destination_store_id,source_customer_id,requested_by)
  values(v_matrix,v_source,p_destination_store_id,v_customer.id,(select auth.uid())) returning id into v_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_source,(select auth.uid()),'customer.network_transfer_requested',
    jsonb_build_object('transfer_id',v_id,'customer_id',v_customer.id,'destination_store_id',p_destination_store_id));
  return 'requested';
end;
$$;

create function public.customer_network_transfers(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return (select coalesce(jsonb_agg(to_jsonb(q) order by (q.status in ('awaiting_consent','consented')) desc,q.requested_at desc,q.id),'[]'::jsonb) from (
    select t.id,t.status,t.requested_at,t.consented_at,t.completed_at,
      concat_ws(' · ',src.name,nullif(src.neighborhood,'')) as source_name,
      concat_ws(' · ',dst.name,nullif(dst.neighborhood,'')) as destination_name,
      coalesce(src.active and dst.active and src.parent_store_id=t.matrix_id and dst.parent_store_id=t.matrix_id and m.active
        and c.archived_at is null and c.full_name<>'Titular anonimizado',false) as available
    from private.network_customer_transfers t
    join public.customers c on c.id=t.source_customer_id and c.store_id=t.source_store_id and c.cpf=v_cpf
    join public.stores src on src.id=t.source_store_id join public.stores dst on dst.id=t.destination_store_id
    join public.stores m on m.id=t.matrix_id
    order by (t.status in ('awaiting_consent','consented')) desc,t.requested_at desc,t.id limit 20
  ) q);
end;
$$;

create function public.respond_customer_network_transfer(p_token text,p_transfer_id uuid,p_accept boolean,p_version integer)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); v_case private.network_customer_transfers;
  v_session uuid; v_status text; v_event text;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_accept is null or p_version is distinct from 1 then return 'invalid'; end if;
  select t.* into v_case from private.network_customer_transfers t
  join public.customers c on c.id=t.source_customer_id and c.store_id=t.source_store_id and c.cpf=v_cpf
  where t.id=p_transfer_id for update of t;
  if not found then return 'unavailable'; end if;
  if (v_case.status='consented' and p_accept) or (v_case.status='declined' and not p_accept) then return v_case.status; end if;
  if v_case.status not in ('awaiting_consent','consented') then return 'unavailable'; end if;

  if p_accept then
    if not exists(select 1 from public.stores src join public.stores dst on dst.id=v_case.destination_store_id
      join public.stores m on m.id=v_case.matrix_id
      join public.customers c on c.id=v_case.source_customer_id and c.store_id=src.id and c.archived_at is null and c.full_name<>'Titular anonimizado'
      where src.id=v_case.source_store_id and src.active and dst.active and m.active
        and src.parent_store_id=m.id and dst.parent_store_id=m.id) then return 'unavailable'; end if;
    select id into v_session from public.customer_sessions where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and cpf=v_cpf;
    if not found then return 'invalid_session'; end if;
    update private.network_customer_transfers set status='consented',responded_at=now(),consented_at=now(),consent_version=p_version,
      consent_session_id=v_session where id=v_case.id;
    v_status:='consented'; v_event:='customer.network_transfer_consented';
  else
    update private.network_customer_transfers set status='declined',responded_at=now() where id=v_case.id;
    v_status:='declined';
    v_event:=case when v_case.status='consented' then 'customer.network_transfer_consent_withdrawn' else 'customer.network_transfer_declined' end;
  end if;
  insert into public.audit_events(store_id,event_type,details)
  values(v_case.source_store_id,v_event,jsonb_build_object('transfer_id',v_case.id,'consent_version',p_version));
  return v_status;
end;
$$;

create function public.finish_store_customer_transfer(p_customer_id uuid,p_transfer_id uuid,p_action text)
returns text language plpgsql security definer set search_path='' as $$
declare v_matrix uuid:=(select private.customer_transfer_matrix()); v_source uuid:=(select private.current_store_id());
  v_case private.network_customer_transfers; v_customer public.customers; v_new uuid;
begin
  if v_matrix is null or p_action is null or p_action not in ('complete','cancel') then
    raise exception 'network customer transfer denied' using errcode='42501';
  end if;
  perform 1 from public.stores where id=v_matrix and active for share;
  if not found or v_matrix is distinct from (select private.customer_transfer_matrix()) then
    raise exception 'network customer transfer denied' using errcode='42501';
  end if;
  perform 1 from public.stores where id=v_source and parent_store_id=v_matrix and active for share;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  select * into v_customer from public.customers where id=p_customer_id and store_id=v_source for update;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  select * into v_case from private.network_customer_transfers where id=p_transfer_id and source_customer_id=p_customer_id
    and source_store_id=v_source and matrix_id=v_matrix for update;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  if (v_case.status='completed' and p_action='complete') or (v_case.status='cancelled' and p_action='cancel') then return v_case.status; end if;
  if v_case.status not in ('awaiting_consent','consented') then return 'unavailable'; end if;
  if p_action='cancel' then
    update private.network_customer_transfers set status='cancelled' where id=v_case.id;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_source,(select auth.uid()),'customer.network_transfer_cancelled',jsonb_build_object('transfer_id',v_case.id));
    return 'cancelled';
  end if;
  if v_case.status<>'consented' then return 'requires_consent'; end if;
  if v_customer.archived_at is not null or v_customer.full_name='Titular anonimizado' then return 'unavailable'; end if;
  perform 1 from public.stores where active and parent_store_id=v_matrix and id=v_case.destination_store_id for share;
  if not found then return 'unavailable'; end if;
  if private.store_is_blocked(v_case.destination_store_id) then return 'unavailable'; end if;

  insert into public.customers(store_id,full_name,cpf,phone,email,created_by)
  values(v_case.destination_store_id,v_customer.full_name,v_customer.cpf,v_customer.phone,v_customer.email,(select auth.uid()))
  on conflict(store_id,cpf) do nothing returning id into v_new;
  if not found then return 'duplicate'; end if;
  update public.customers set archived_at=now() where id=v_customer.id;
  update private.network_customer_transfers set status='completed',destination_customer_id=v_new,completed_at=now() where id=v_case.id;
  insert into public.audit_events(store_id,actor_id,event_type,details) values
    (v_source,(select auth.uid()),'customer.network_transfer_completed',jsonb_build_object('transfer_id',v_case.id,
      'customer_id',v_customer.id,'destination_store_id',v_case.destination_store_id)),
    (v_case.destination_store_id,(select auth.uid()),'customer.network_transfer_received',jsonb_build_object('transfer_id',v_case.id,
      'customer_id',v_new,'source_store_id',v_source));
  return 'completed';
end;
$$;

revoke all on function private.customer_transfer_matrix(),public.store_customer_transfer_options(uuid),public.request_store_customer_transfer(uuid,uuid),
  public.customer_network_transfers(text),public.respond_customer_network_transfer(text,uuid,boolean,integer),public.finish_store_customer_transfer(uuid,uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.store_customer_transfer_options(uuid),public.request_store_customer_transfer(uuid,uuid),
  public.finish_store_customer_transfer(uuid,uuid,text) to authenticated;
grant execute on function public.customer_network_transfers(text),public.respond_customer_network_transfer(text,uuid,boolean,integer) to anon;
