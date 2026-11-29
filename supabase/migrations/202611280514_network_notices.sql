-- Notices from the network administration to its units, with read confirmation per unit.
-- No direct table access: the administration and the units use the functions below.

create table public.network_notices (
  id uuid primary key default gen_random_uuid(),
  root_store_id uuid not null references public.stores(id),
  title text not null check (length(trim(title)) between 3 and 120),
  body text not null check (length(trim(body)) between 3 and 4000),
  store_ids uuid[] not null check (cardinality(store_ids) between 1 and 200),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create index network_notices_root_idx on public.network_notices(root_store_id, created_at desc);
create index network_notices_targets_idx on public.network_notices using gin (store_ids);
create table public.network_notice_reads (
  notice_id uuid not null references public.network_notices(id) on delete cascade,
  store_id uuid not null references public.stores(id),
  user_id uuid not null references auth.users(id),
  read_at timestamptz not null default now(),
  primary key (notice_id, store_id, user_id)
);
alter table public.network_notices enable row level security;
alter table public.network_notice_reads enable row level security;
revoke all on public.network_notices, public.network_notice_reads from public, anon, authenticated;
-- Read and written only through the functions below (security definer); no direct access for anyone.
create policy network_notices_no_direct on public.network_notices for all to authenticated using (false) with check (false);
create policy network_notice_reads_no_direct on public.network_notice_reads for all to authenticated using (false) with check (false);

create function public.create_network_notice(p_title text, p_body text, p_store_ids uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_root uuid := (select private.network_root_id()); v_ids uuid[]; v_id uuid;
begin
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_store_ids, '{}')) x;
  if v_root is null or v_ids is null
    or exists (select 1 from unnest(v_ids) x where not exists (select 1 from private.network_units() u where u.store_id = x)) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_title, ''))) not between 3 and 120 or length(trim(coalesce(p_body, ''))) not between 3 and 4000 then
    raise exception 'invalid notice' using errcode = '22023';
  end if;
  insert into public.network_notices(root_store_id, title, body, store_ids, created_by)
  values (v_root, trim(p_title), trim(p_body), v_ids, (select auth.uid())) returning id into v_id;
  insert into public.audit_events(store_id, actor_id, event_type, details)
  values (v_root, (select auth.uid()), 'network.notice_sent', jsonb_build_object('notice_id', v_id, 'units', cardinality(v_ids)));
  return v_id;
end; $$;

create function public.archive_network_notice(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.network_notices set archived_at = now()
  where id = p_id and archived_at is null and root_store_id = (select private.network_root_id())
    and exists (select 1 from private.network_units());
  if not found then raise exception 'notice not found' using errcode = 'P0002'; end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
  values ((select private.network_root_id()), (select auth.uid()), 'network.notice_archived', jsonb_build_object('notice_id', p_id));
end; $$;

-- Administration view: each notice with the units that confirmed reading (any person of the unit).
create function public.network_notices_overview(p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_root uuid := (select private.network_root_id()); v_page integer := least(greatest(coalesce(p_page, 1), 1), 1000);
begin
  if v_root is null or not exists (select 1 from private.network_units()) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  return jsonb_build_object('page', v_page, 'items', coalesce((select jsonb_agg(jsonb_build_object(
      'id', n.id, 'title', n.title, 'body', n.body, 'created_at', n.created_at, 'archived_at', n.archived_at,
      'targets', (select jsonb_agg(jsonb_build_object('store_id', t, 'read_at',
          (select min(r.read_at) from public.network_notice_reads r where r.notice_id = n.id and r.store_id = t)) order by t)
        from unnest(n.store_ids) t)
    ) order by n.created_at desc, n.id)
    from (select * from public.network_notices where root_store_id = v_root order by created_at desc, id limit 20 offset (v_page - 1) * 20) n), '[]'::jsonb));
end; $$;

-- Unit view: active notices addressed to the unit of the request, with this person's read mark.
create function public.unit_network_notices()
returns table (id uuid, title text, body text, created_at timestamptz, read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, n.title, n.body, n.created_at,
    (select r.read_at from public.network_notice_reads r where r.notice_id = n.id and r.user_id = (select auth.uid())
      and r.store_id = (select private.current_store_id()))
  from public.network_notices n
  where (select private.current_store_id()) is not null and n.archived_at is null
    and (select private.current_store_id()) = any(n.store_ids)
  order by n.created_at desc, n.id limit 50
$$;

create function public.mark_network_notice_read(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not exists (select 1 from public.network_notices n where n.id = p_id and n.archived_at is null and v_store = any(n.store_ids)) then
    raise exception 'notice not found' using errcode = 'P0002';
  end if;
  insert into public.network_notice_reads(notice_id, store_id, user_id) values (p_id, v_store, (select auth.uid()))
  on conflict do nothing;
end; $$;

revoke all on function public.create_network_notice(text, text, uuid[]), public.archive_network_notice(uuid),
  public.network_notices_overview(integer), public.unit_network_notices(), public.mark_network_notice_read(uuid) from public, anon;
grant execute on function public.create_network_notice(text, text, uuid[]), public.archive_network_notice(uuid),
  public.network_notices_overview(integer), public.unit_network_notices(), public.mark_network_notice_read(uuid) to authenticated;
