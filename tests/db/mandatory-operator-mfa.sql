select set_config('qa.mfa.operator',gen_random_uuid()::text,true);
select set_config('qa.mfa.store',gen_random_uuid()::text,true);
insert into auth.users(id,email) values(current_setting('qa.mfa.operator')::uuid,'mfa-operator@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.mfa.operator')::uuid,'operator','admin');
insert into public.stores(id,slug,name) values(current_setting('qa.mfa.store')::uuid,'mfa-test-fixture','MFA test');

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal1','sub',current_setting('qa.mfa.operator'))::text,true);
set local role authenticated;
do $$
begin
  if not public.operator_mfa_required() then raise exception 'operator enrolment not required'; end if;
  if not exists(select 1 from public.user_memberships where user_id=current_setting('qa.mfa.operator')::uuid) then
    raise exception 'operator must be able to identify their own enrolment role';
  end if;
  if exists(select 1 from public.stores where id=current_setting('qa.mfa.store')::uuid) then
    raise exception 'unenrolled operator exposed store data';
  end if;
  begin
    perform public.set_service_hours(9,18,array[1,2],false);
    raise exception 'operator changed settings without AAL2';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.mfa.operator'))::text,true);
set local role authenticated;
do $$
begin
  if public.operator_mfa_required() or not exists(select 1 from public.stores where id=current_setting('qa.mfa.store')::uuid) then
    raise exception 'authenticated AAL2 operator still locked out';
  end if;
  perform public.set_service_hours(9,18,array[1,2],false);
  if not (select require_operator_mfa from public.platform_settings where singleton) then
    raise exception 'legacy false flag disabled operator MFA';
  end if;
end;
$$;
reset role;
