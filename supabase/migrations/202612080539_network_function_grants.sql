-- In production part of the network functions was created by supabase_admin and the later ones, owned by postgres, could
-- not call them ("permission denied for function network_units"). The grant belongs to the owner, so it runs without the
-- postgres role of the release script. It gives nothing to the API roles.
reset role;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as name from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.prokind = 'f' and not pg_catalog.has_function_privilege('postgres', p.oid, 'execute') loop
    execute format('grant execute on function %s to postgres', f.name);
  end loop;
end
$$;
