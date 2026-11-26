-- requires: field-goal-results.sql
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',(select id from qa_fg_ids where key='store_user'))::text,true);
set local role authenticated;
do $$
begin
  if not public.record_data_export('loja/clientes',array['filtro','q','invalid_sensitive_key','q'],7,false,null,
      '{"de":"2026-11-01","q":"private"}'::jsonb) then
    raise exception 'allowed store export did not register';
  end if;
  begin
    perform public.record_data_export('operador/clientes',array[]::text[],1);
    raise exception 'store impersonated an operator export';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_data_export('loja/clientes',array[]::text[],2,true);
    raise exception 'full document export passed without a second factor';
  exception when invalid_authorization_specification then null;
  end;
end;
$$;
reset role;
do $$
begin
  if (select count(*) from public.audit_events where event_type='data.exported' and actor_id=(select id from qa_fg_ids where key='store_user'))<>1
    or not exists(select 1 from public.audit_events where event_type='data.exported' and store_id=(select id from qa_fg_ids where key='store')
      and details=jsonb_build_object('scope','loja/clientes','filters',array['filtro','q'],'row_count',7,'full_document',false,
        'period','{"de":"2026-11-01"}'::jsonb)) then
    raise exception 'audit does not reflect the actor and active store with sanitized filter metadata';
  end if;
end;
$$;

insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
values(gen_random_uuid(),(select id from qa_fg_ids where key='store_user'),'verified','totp',now(),now());
select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal2','sub',(select id from qa_fg_ids where key='store_user'),
  'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)))::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.record_data_export('loja/clientes',array[]::text[],1,true);
    raise exception 'expired second factor authorized a full document export';
  exception when invalid_authorization_specification then null;
  end;
  perform set_config('request.jwt.claims',jsonb_set((select auth.jwt()),'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))-30))::text,true);
  if not public.record_data_export('loja/clientes',array[]::text[],1,true) then
    raise exception 'a current verified factor did not permit the intended export';
  end if;
end;
$$;
reset role;
