do $$
declare
  v_role name;
begin
  foreach v_role in array array['anon', 'authenticated', 'service_role']::name[] loop
    if has_schema_privilege(v_role, 'ops', 'usage')
      or has_table_privilege(v_role, 'ops.applied_migrations', 'select, insert, update, delete') then
      raise exception 'API role can access the migration ledger: %', v_role;
    end if;
  end loop;

  insert into ops.applied_migrations(version, file_sha256, release_tag)
  values ('202611270479', repeat('a', 64), 'release-aaaaaaaaaaaa');
  if not exists (select from ops.applied_migrations where version = '202611270479'
    and applied_at is not null and applied_by = session_user) then
    raise exception 'migration receipt did not preserve its writer and time';
  end if;
  begin
    insert into ops.applied_migrations(version, file_sha256, release_tag)
    values ('202611270479', repeat('b', 64), 'release-bbbbbbbbbbbb');
    raise exception 'duplicate version allowed';
  exception when unique_violation then null;
  end;
  begin
    insert into ops.applied_migrations(version, file_sha256, release_tag)
    values ('202611270480', 'invalid', 'release-aaaaaaaaaaaa');
    raise exception 'invalid checksum allowed';
  exception when check_violation then null;
  end;
end $$;
