reset role;
do $$
declare
  v_table text;
begin
  select string_agg(table_name || ':' || privilege_type, ', ') into v_table
  from information_schema.role_table_grants
  where table_schema = 'public' and (grantee = 'anon' or (grantee = 'authenticated' and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')));
  if v_table is not null then raise exception 'API roles keep table privileges RLS cannot guard: %', v_table; end if;

  create table public.qa_default_privileges_probe(id int primary key);
  if has_table_privilege('anon', 'public.qa_default_privileges_probe', 'select')
    or has_table_privilege('authenticated', 'public.qa_default_privileges_probe', 'truncate') then
    raise exception 'new tables still grant anon access or truncate by default';
  end if;
  drop table public.qa_default_privileges_probe;
end $$;
