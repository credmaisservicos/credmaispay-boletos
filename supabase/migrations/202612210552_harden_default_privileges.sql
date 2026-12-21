-- Postgres default privileges in public still gave anon every privilege on new tables, and each migration had to
-- revoke them table by table: three tables escaped. RLS blocked their rows, but TRUNCATE, REFERENCES and TRIGGER
-- are not subject to RLS. Anon reaches data only through the token-checked functions, so it needs no table grant.

revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;
-- supabase_admin exists only in the Supabase image, not in the bare test database.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_admin') then
    alter default privileges for role supabase_admin in schema public revoke all on tables from anon;
    alter default privileges for role supabase_admin in schema public revoke truncate, references, trigger on tables from authenticated;
    -- New functions created by supabase_admin were executable by anon by default; each public function grants it explicitly.
    alter default privileges for role supabase_admin in schema public revoke execute on functions from anon;
  end if;
end $$;
