-- Saved queue filters: each operator keeps named shortcuts of the analysis queue ("minhas acima de R$ 2 mil").
-- A row is private to its owner. The query holds only the keys the queue page understands (validated by the server action).

create table if not exists public.operator_saved_filters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  query text not null check (char_length(query) between 1 and 300),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
create index if not exists operator_saved_filters_user_idx on public.operator_saved_filters (user_id, created_at);

alter table public.operator_saved_filters enable row level security;
revoke all on public.operator_saved_filters from public, anon;
grant select, insert, delete on public.operator_saved_filters to authenticated;

create policy operator_saved_filters_read on public.operator_saved_filters for select to authenticated
  using ((select private.is_operator()) and user_id = (select auth.uid()));
create policy operator_saved_filters_insert on public.operator_saved_filters for insert to authenticated
  with check ((select private.is_operator()) and user_id = (select auth.uid()));
create policy operator_saved_filters_delete on public.operator_saved_filters for delete to authenticated
  using ((select private.is_operator()) and user_id = (select auth.uid()));

-- At most 10 per operator, checked in the database so a second tab or a direct call cannot pass the limit.
create or replace function private.limit_operator_saved_filters()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('operator_saved_filters:' || new.user_id::text));
  if (select count(*) from public.operator_saved_filters where user_id = new.user_id) >= 10 then
    raise exception 'too many saved filters' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.limit_operator_saved_filters() from public, anon, authenticated;

drop trigger if exists operator_saved_filters_limit on public.operator_saved_filters;
create trigger operator_saved_filters_limit before insert on public.operator_saved_filters
  for each row execute function private.limit_operator_saved_filters();
