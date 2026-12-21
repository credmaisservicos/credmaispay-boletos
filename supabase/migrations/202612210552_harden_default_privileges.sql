-- Postgres default privileges in public still gave anon every privilege on new tables, and each migration had to
-- revoke them table by table: three tables escaped. RLS blocked their rows, but TRUNCATE, REFERENCES and TRIGGER
-- are not subject to RLS. Anon reaches data only through the token-checked functions, so it needs no table grant.

revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- Migrations run as postgres, which owns every app table.
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;
