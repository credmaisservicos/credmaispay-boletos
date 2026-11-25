select set_config('qa.net.root', gen_random_uuid()::text, true);
select set_config('qa.net.branch', gen_random_uuid()::text, true);
select set_config('qa.net.inactive', gen_random_uuid()::text, true);
select set_config('qa.net.other', gen_random_uuid()::text, true);
select set_config('qa.net.owner', gen_random_uuid()::text, true);
select set_config('qa.net.local', gen_random_uuid()::text, true);
select set_config('qa.net.operator', gen_random_uuid()::text, true);

insert into public.stores(id, name, slug, parent_store_id, active)
select id::uuid, name, id, parent::uuid, active from (values
  (current_setting('qa.net.root'), 'QA Optical Matrix', null, true),
  (current_setting('qa.net.branch'), 'QA Optical Branch', current_setting('qa.net.root'), true),
  (current_setting('qa.net.inactive'), 'QA Inactive Branch', current_setting('qa.net.root'), false),
  (current_setting('qa.net.other'), 'QA Unrelated Store', null, true)
) as fixture(id, name, parent, active);
insert into auth.users(id, email)
select id::uuid, id || '@example.invalid' from unnest(array[
  current_setting('qa.net.owner'), current_setting('qa.net.local'), current_setting('qa.net.operator')
]) as id;
insert into public.user_memberships(user_id, store_id, role, operator_role) values
  (current_setting('qa.net.owner')::uuid, current_setting('qa.net.root')::uuid, 'store_admin', null),
  (current_setting('qa.net.local')::uuid, current_setting('qa.net.branch')::uuid, 'store_admin', null),
  (current_setting('qa.net.operator')::uuid, null, 'operator', 'admin');

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.branch'))::text, true);
set local role authenticated;
do $$
begin
  if private.current_store_id() is not null then raise exception 'commercial relationship alone granted access'; end if;
  begin
    perform public.set_store_network_admin(current_setting('qa.net.root')::uuid, current_setting('qa.net.owner')::uuid);
    raise exception 'owner provisioned own network administration';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operator_store_network_admin(current_setting('qa.net.root')::uuid);
    raise exception 'owner opened operator settings for network administration';
  exception when insufficient_privilege then null;
  end;
end
$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.set_store_network_admin(current_setting('qa.net.root')::uuid, current_setting('qa.net.owner')::uuid);
do $$
begin
  if public.operator_store_network_admin(current_setting('qa.net.root')::uuid) is distinct from current_setting('qa.net.owner')::uuid then
    raise exception 'operator cannot confirm configured matrix administrator';
  end if;
  begin
    perform public.set_store_network_admin(current_setting('qa.net.root')::uuid, current_setting('qa.net.local')::uuid);
    raise exception 'branch manager could be provisioned as direct matrix administrator';
  exception when invalid_parameter_value then null;
  end;
end
$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
declare
  branch uuid := current_setting('qa.net.branch')::uuid;
begin
  if private.current_store_id() is distinct from branch or not private.is_store_admin() then raise exception 'owner missing the active branch'; end if;
  if private.unit_role(branch::text) is distinct from 'store_admin' then raise exception 'path-scoped role missing in authorized branch'; end if;
  if (select units from public.current_unit()) <> 2 then raise exception 'active unit count incorrect'; end if;
  if (select count(*) from public.my_store_network()) <> 3 then raise exception 'matrix or branch metadata missing'; end if;
  if (select count(*) from public.owner_units_summary(current_date, current_date, null)) <> 2 then raise exception 'summary missing active branches'; end if;
  if exists (select 1 from public.stores where id = current_setting('qa.net.other')::uuid) then raise exception 'store policy leaked unrelated store'; end if;
  if private.unit_role(current_setting('qa.net.inactive')) is not null then raise exception 'access to inactive branch'; end if;
  perform set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.other'))::text, true);
  if private.current_store_id() is not null then raise exception 'unauthorized header fell back to matrix'; end if;
  perform set_config('request.headers', '{"x-active-store":"invalid"}', true);
  if private.current_store_id() is not null then raise exception 'malformed header fell back to matrix'; end if;
end
$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.local'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', '{}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.my_store_network()) <> 0 or not private.is_store_admin() then raise exception 'branch admin got network access or lost local operating access'; end if;
  begin
    perform public.set_staff_visibility(true);
    raise exception 'branch admin retained centralized team administration';
  exception when insufficient_privilege then null;
  end;
end
$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.set_store_network_admin(current_setting('qa.net.root')::uuid, null);
reset role;
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.branch'))::text, true);
set local role authenticated;
do $$
begin
  if private.current_store_id() is not null or private.unit_role(current_setting('qa.net.branch')) is not null then
    raise exception 'revoked matrix retained branch access';
  end if;
end
$$;
reset role;
