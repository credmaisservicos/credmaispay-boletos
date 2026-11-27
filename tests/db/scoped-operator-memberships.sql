-- requires: store-modules.sql
select set_config('qa.opfn.collection',gen_random_uuid()::text,true);
select set_config('qa.opfn.support',gen_random_uuid()::text,true);
select set_config('qa.opfn.auditor',gen_random_uuid()::text,true);
insert into auth.users(id,email) values
  (current_setting('qa.opfn.collection')::uuid,'op-collection@example.invalid'),
  (current_setting('qa.opfn.support')::uuid,'op-support@example.invalid'),
  (current_setting('qa.opfn.auditor')::uuid,'op-audit@example.invalid');
insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
values(gen_random_uuid(),current_setting('qa.sm.operator')::uuid,'verified','totp',now(),now());

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  begin perform public.set_operator_function_access(current_setting('qa.opfn.collection')::uuid,'collection',true);
    raise exception 'missing recent MFA passed'; exception when invalid_authorization_specification then null; end;
end $$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.operator'),'aal','aal2','amr',
  jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
do $$begin
  if not public.set_operator_function_access(current_setting('qa.opfn.collection')::uuid,'collection',true)
    or not public.set_operator_function_access(current_setting('qa.opfn.support')::uuid,'support',true)
    or not public.set_operator_function_access(current_setting('qa.opfn.auditor')::uuid,'auditor',true) then
    raise exception 'provisioning failed'; end if;
  if (select count(*) from public.operator_function_team())<>3 then raise exception 'scoped operators missing from directory'; end if;
  begin perform public.set_operator_function_access(current_setting('qa.sm.user_a')::uuid,'auditor',true);
    raise exception 'existing store account gained overlapping membership'; exception when unique_violation then null; end;
  begin perform public.assign_operator(current_setting('qa.opfn.auditor')::uuid,'admin');
    raise exception 'scoped member gained legacy admin'; exception when unique_violation then null; end;
end $$;
reset role;

do $$
declare v_scope text; v_uid uuid; v_profile jsonb;
begin
  foreach v_scope in array array['collection','support','auditor'] loop
    v_uid:=current_setting('qa.opfn.'||v_scope)::uuid;
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_uid,'aal','aal1')::text,true);
    set local role authenticated;
    v_profile:=public.operator_function_profile();
    if not public.operator_mfa_required() or v_profile->>'function' is distinct from v_scope or v_profile->>'needs_mfa' is distinct from 'true' then
      raise exception 'native setup did not require MFA for scoped operator %',v_scope; end if;
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_uid,'aal','aal2')::text,true);
    v_profile:=public.operator_function_profile();
    if v_profile->>'needs_mfa' is distinct from 'false' or private.is_operator() or private.operator_can('finance')
      or private.operator_can('credit') or private.operator_can('admin') then raise exception 'scoped profile grew legacy capability'; end if;
    if exists(select 1 from public.customers where id=current_setting('qa.sm.customer_a')::uuid)
      or exists(select 1 from public.applications where id=current_setting('qa.sm.app')::uuid) then
      raise exception 'scoped account read old customer or application tables'; end if;
    begin perform public.operator_function_team(); raise exception 'scoped operator read administrative directory'; exception when insufficient_privilege then null; end;
    reset role;
  end loop;
end $$;
