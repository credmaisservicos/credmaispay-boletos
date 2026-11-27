-- requires: store-agenda.sql
-- requires: operator-task-queue.sql
reset role;
update public.user_memberships set operator_role='admin' where user_id=current_setting('qa.tq.c')::uuid;
insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
values(gen_random_uuid(),current_setting('qa.tq.c')::uuid,'verified','totp',now(),now());
insert into public.feature_flags(key,description) values ('qa_flag','Teste de habilitação para unidades');

set local role authenticated;
do $$
declare
  v_admin text:=current_setting('qa.tq.c');
  v_analyst text:=current_setting('qa.tq.a');
  v_store_admin text:=current_setting('qa.ag.admin');
  v_other_admin text:=current_setting('qa.ag.other_admin');
  v_store uuid:=current_setting('qa.ag.store')::uuid;
  v_other_store uuid:=current_setting('qa.ag.other_store')::uuid;
  v_amr jsonb:=jsonb_build_array(jsonb_build_object('method','mfa/phone','timestamp',floor(extract(epoch from now()))::bigint));
begin
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_store_admin,'aal','aal2','amr',v_amr)::text,true);
  if public.store_feature_enabled('qa_flag',v_store) or exists (select 1 from public.feature_flags where key='qa_flag') then
    raise exception 'disabled flag was exposed to a store';
  end if;
  begin
    perform public.operator_set_feature_flag('qa_flag','on','{}',0);
    raise exception 'store changed rollout';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_analyst,'aal','aal2','amr',v_amr)::text,true);
  begin
    perform public.operator_set_feature_flag('qa_flag','on','{}',0);
    raise exception 'analyst changed rollout';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_admin,'aal','aal2','amr','[]'::jsonb)::text,true);
  begin
    perform public.operator_set_feature_flag('qa_flag','on','{}',0);
    raise exception 'admin used old MFA to roll out';
  exception when invalid_authorization_specification then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_admin,'aal','aal2','amr',v_amr)::text,true);
  begin
    update public.feature_flags set state='on' where key='qa_flag';
    raise exception 'admin bypassed rollout action';
  exception when insufficient_privilege then null; end;
  begin
    perform public.operator_set_feature_flag('qa_flag','pilot','{}',0);
    raise exception 'empty pilot was accepted';
  exception when invalid_parameter_value then null; end;
  if not public.operator_set_feature_flag('qa_flag','pilot',array[v_store],0) then raise exception 'pilot did not save'; end if;
  if not public.operator_set_feature_flag('qa_flag','pilot',array[v_store],1) then raise exception 'retry did not preserve rollout'; end if;
  begin
    perform public.operator_set_feature_flag('qa_flag','on','{}',0);
    raise exception 'stale operator overwrote pilot';
  exception when sqlstate 'P4092' then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_store_admin,'aal','aal2','amr',v_amr)::text,true);
  if not public.store_feature_enabled('qa_flag',v_store) or public.store_feature_enabled('qa_flag',v_other_store) then
    raise exception 'pilot decision did not use active store';
  end if;
  if (select count(*) from public.feature_flag_stores where flag_key='qa_flag' and store_id=v_store)<>1
    or exists (select 1 from public.security_events where event_type='feature_flag.changed') then
    raise exception 'store membership or audit visibility is incorrect';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other_admin,'aal','aal2','amr',v_amr)::text,true);
  if public.store_feature_enabled('qa_flag',v_other_store) or exists (select 1 from public.feature_flag_stores where flag_key='qa_flag')
    or exists (select 1 from public.feature_flags where key='qa_flag') then raise exception 'store read another pilot'; end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  if public.store_feature_enabled('qa_flag',v_store) then raise exception 'requested unit bypassed membership'; end if;
  perform set_config('request.headers','{}',true);

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_admin,'aal','aal2','amr',v_amr)::text,true);
  if not public.operator_set_feature_flag('qa_flag','on','{}',1) then raise exception 'global rollout did not save'; end if;
  if exists (select 1 from public.feature_flag_stores where flag_key='qa_flag') then raise exception 'global rollout kept stale unit rows'; end if;
  if (select count(*) from public.security_events where event_type='feature_flag.changed' and details->>'key'='qa_flag')<>2 then
    raise exception 'expected two audited updates, excluding retry';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other_admin,'aal','aal2','amr',v_amr)::text,true);
  if not public.store_feature_enabled('qa_flag',v_other_store) or public.store_feature_enabled('unknown_flag',v_other_store) then
    raise exception 'global or unknown flag returned the wrong decision';
  end if;
end;
$$;

reset role;
set local role anon;
do $$begin
  begin
    perform public.store_feature_enabled('qa_flag',null);
    raise exception 'anon could request activation information';
  exception when insufficient_privilege then null; end;
end$$;
