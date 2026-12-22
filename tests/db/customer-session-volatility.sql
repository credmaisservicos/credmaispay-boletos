-- A function that reads the customer session also writes last_seen_at, so it cannot be STABLE or IMMUTABLE:
-- PostgREST would call it in a read-only transaction and fail with 25006.
reset role;
do $$
declare v_list text;
begin
  select string_agg(n.nspname || '.' || p.proname, ', ') into v_list
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.provolatile in ('s', 'i') and n.nspname in ('public', 'private')
    and p.prosrc ilike '%customer_session_cpf%';
  if v_list is not null then raise exception 'read-only functions call the writing customer session lookup: %', v_list; end if;
end;
$$;
