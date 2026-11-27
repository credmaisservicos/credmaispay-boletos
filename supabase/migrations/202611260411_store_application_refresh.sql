-- Minimal invalidations for the active tab. The application table keeps its request-scoped RLS.
create table public.store_application_refresh (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  staff_user_id uuid references auth.users(id) on delete cascade,
  changed_at timestamptz not null default clock_timestamp(),
  unique nulls not distinct (store_id,staff_user_id)
);
alter table public.store_application_refresh enable row level security;
revoke all on public.store_application_refresh from public,anon,authenticated,service_role;
grant select on public.store_application_refresh to authenticated;

-- A NULL recipient is for staff who can see the entire unit. Personal invalidations are visible only to their recipient.
create policy store_application_refresh_read on public.store_application_refresh for select to authenticated
using (private.unit_can(store_id::text,'propostas_ler') and (
  (staff_user_id is null and private.unit_can(store_id::text,'propostas_unidade')) or staff_user_id=(select auth.uid())
));

create function private.publish_store_application_refresh()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=case when tg_op='DELETE' then old.store_id else new.store_id end;
  v_staff uuid:=case when tg_op='DELETE' then old.created_by else new.created_by end;
begin
  insert into public.store_application_refresh(store_id,staff_user_id)
  values(v_store,null),(v_store,v_staff)
  on conflict(store_id,staff_user_id) do update set changed_at=excluded.changed_at;
  return null;
end;
$$;
revoke all on function private.publish_store_application_refresh() from public,anon,authenticated,service_role;

create trigger store_application_refresh after insert or update or delete on public.applications
  for each row execute function private.publish_store_application_refresh();

-- Default replica identity publishes only a random marker ID on DELETE, when Realtime cannot check row visibility.
do $$
begin
  if exists(select 1 from pg_catalog.pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.store_application_refresh;
  end if;
end;
$$;
