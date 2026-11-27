insert into public.feature_flags(key,description)
values ('metricas_de_uso','Medição de uso do produto');

create table private.product_events (
  occurred_at timestamptz not null default clock_timestamp(),
  event text not null check (event in ('import.started','import.completed','import.with_errors')),
  panel text not null check (panel='loja'),
  store_id uuid not null references public.stores(id) on delete cascade,
  actor_role text not null check (actor_role in ('store_admin','store_staff')),
  properties jsonb not null check (coalesce(
    properties->>'kind' in ('customers','products') and properties->>'origin' in ('spreadsheet','json','api','nfe','connector')
    and properties=jsonb_build_object('kind',properties->>'kind','origin',properties->>'origin'), false))
) partition by range (occurred_at);
alter table private.product_events enable row level security;
revoke all on private.product_events from public,anon,authenticated,service_role;
create index product_events_store_event_idx on private.product_events(store_id,event,occurred_at);

create function private.rotate_product_event_partitions()
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_month date:=date_trunc('month',now() at time zone 'UTC')::date;
  v_start date;
  v_end date;
  v_name text;
  v_removed integer:=0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('product-event-partitions',0)) then return 0; end if;
  for v_offset in 0..2 loop
    v_start:=(v_month+make_interval(months=>v_offset))::date;
    v_end:=(v_start+interval '1 month')::date;
    v_name:='product_events_'||to_char(v_start,'YYYYMM');
    if to_regclass(format('private.%I',v_name)) is null then
      execute format('create table private.%I partition of private.product_events for values from (%L) to (%L)',
        v_name,(v_start::timestamp at time zone 'UTC'),(v_end::timestamp at time zone 'UTC'));
      execute format('alter table private.%I enable row level security',v_name);
      execute format('revoke all on private.%I from public,anon,authenticated,service_role',v_name);
    end if;
  end loop;
  for v_name in
    select c.relname from pg_inherits i join pg_class c on c.oid=i.inhrelid join pg_namespace n on n.oid=c.relnamespace
    where i.inhparent='private.product_events'::regclass and n.nspname='private'
    and c.relname ~ '^product_events_[0-9]{6}$'
    and right(c.relname,6)<to_char(v_month-interval '12 months','YYYYMM')
  loop
    execute format('drop table private.%I',v_name);
    v_removed:=v_removed+1;
  end loop;
  return v_removed;
end;
$$;

create function public.maintain_product_event_partitions()
returns integer language plpgsql security definer set search_path='' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  return private.rotate_product_event_partitions();
end;
$$;

create function private.record_import_product_events()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  v_role text;
  v_properties jsonb:=jsonb_build_object('kind',new.kind,'origin',new.origin);
begin
  if new.store_id is distinct from (select private.current_store_id()) or not private.feature_enabled('metricas_de_uso') then return null; end if;
  select u.role::text into v_role from private.active_unit() u limit 1;
  if tg_op='INSERT' then
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values ('import.started','loja',new.store_id,v_role,v_properties);
    return null;
  end if;
  if old.status<>new.status and new.status='completed' then
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values ('import.completed','loja',new.store_id,v_role,v_properties);
  end if;
  if old.rejected_rows=0 and (new.rejected_rows>0 or (old.status<>new.status and new.status='failed')) then
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values ('import.with_errors','loja',new.store_id,v_role,v_properties);
  end if;
  return null;
exception when check_violation then
  -- An unavailable partition or incompatible metric cannot stop a store import.
  return null;
end;
$$;

create trigger record_import_product_events after insert or update of status,rejected_rows on public.import_jobs
  for each row execute function private.record_import_product_events();

revoke all on function private.rotate_product_event_partitions(),private.record_import_product_events(),
  public.maintain_product_event_partitions() from public,anon,authenticated,service_role;
grant execute on function public.maintain_product_event_partitions() to service_role;
select private.rotate_product_event_partitions();
notify pgrst,'reload schema';
