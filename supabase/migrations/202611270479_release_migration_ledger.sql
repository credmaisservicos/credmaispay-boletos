create schema ops;
revoke all on schema ops from public, anon, authenticated, service_role;

create table ops.applied_migrations (
  version text primary key check (version ~ '^[0-9]{12}$'),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz not null default now(),
  release_tag text not null check (release_tag ~ '^release-[0-9a-f]{12}$'),
  applied_by name not null default session_user
);

alter table ops.applied_migrations enable row level security;
revoke all on ops.applied_migrations from public, anon, authenticated, service_role;
create policy applied_migrations_postgres on ops.applied_migrations
  for all to postgres using (true) with check (true);
