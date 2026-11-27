-- requires: store-modules.sql
select set_config('qa.export.finance',gen_random_uuid()::text,true);
select set_config('qa.export.analyst',gen_random_uuid()::text,true);
select set_config('qa.export.pre',gen_random_uuid()::text,true);
select set_config('qa.export.referral',gen_random_uuid()::text,true);
insert into auth.users(id,email) values
  (current_setting('qa.export.finance')::uuid,'cpf-export-finance@example.invalid'),
  (current_setting('qa.export.analyst')::uuid,'cpf-export-analyst@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values
  (current_setting('qa.export.finance')::uuid,'operator','finance'),
  (current_setting('qa.export.analyst')::uuid,'operator','analyst');
insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
select gen_random_uuid(),id,'verified','totp',now(),now() from auth.users where id in (
  current_setting('qa.export.finance')::uuid,current_setting('qa.export.analyst')::uuid,current_setting('qa.sm.operator')::uuid);
insert into public.pre_applications(id,store_id,full_name,cpf,phone,consent_at)
values(current_setting('qa.export.pre')::uuid,current_setting('qa.sm.store_a')::uuid,'Synthetic referred customer','19000000002','11900000002',now());
insert into public.customer_referral_codes(cpf,code) values('19000000001','QATEST32');
insert into public.referrals(id,code,referrer_cpf,referrer_first_name,store_id,pre_application_id,referred_cpf_hash,status,sale_id,qualified_at,note)
values(current_setting('qa.export.referral')::uuid,'QATEST32','19000000001','Synthetic',current_setting('qa.sm.store_a')::uuid,
  current_setting('qa.export.pre')::uuid,encode(extensions.digest('19000000002','sha256'),'hex'),'qualificada',current_setting('qa.sm.sale')::uuid,now(),'Benefício QA · CPF 190.000.000-01');

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.export.finance'),'aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-30)))::text,true);
set local role authenticated;
do $$declare v_referral jsonb; begin
  v_referral:=public.operator_referrals('qualificada',1)#>'{rows,0}';
  if v_referral->>'referrer_cpf' is distinct from '***.***.***-01' or v_referral::text ~ '19000000001|190\.000\.000-01'
    or v_referral->>'code' is distinct from 'QATEST32' or v_referral->>'application_id' is distinct from current_setting('qa.sm.app') then
    raise exception 'finance got a full CPF or lost the referral code and sale linkage';end if;
  if not public.record_data_export('operador/vencidas',array[]::text[],1,false)
    or not public.record_data_export('operador/indicacoes',array['filtro','pagina'],1,false) then
    raise exception 'finance masked export did not register';end if;
  begin perform public.record_data_export('operador/vencidas',array[]::text[],1,true);
    raise exception 'finance authorized a full CPF overdue CSV despite role'; exception when insufficient_privilege then null; end;
  begin perform public.record_data_export('operador/indicacoes',array[]::text[],1,true);
    raise exception 'finance authorized a full CPF referrals CSV despite role'; exception when insufficient_privilege then null; end;
  perform public.set_referral_status(current_setting('qa.export.referral')::uuid,'recompensada','Benefício concedido');
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.export.analyst'),'aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)))::text,true);
set local role authenticated;
do $$begin
  if public.operator_referrals('recompensada',1)#>>'{rows,0,referrer_cpf}' is distinct from '19000000001' then
    raise exception 'analyst lost referral CPF or finance lost the reward action';end if;
  begin perform public.record_data_export('operador/indicacoes',array[]::text[],1,true);
    raise exception 'stale MFA authorized a complete referral CPF export'; exception when invalid_authorization_specification then null; end;
  perform set_config('request.jwt.claims',jsonb_set((select auth.jwt()),'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))-30))::text,true);
  if not public.record_data_export('operador/indicacoes',array['filtro','pagina','cpf_completo'],1,true) then
    raise exception 'authorized referral audit was not recorded';end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.operator'),'aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-30)))::text,true);
set local role authenticated;
do $$begin
  if not public.record_data_export('operador/vencidas',array[]::text[],1,true) then raise exception 'administrator lost allowed full CPF overdue CSV';end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  begin perform public.operator_referrals(null,1);
    raise exception 'store viewed operator referrals'; exception when insufficient_privilege then null; end;
  begin perform public.record_data_export('operador/indicacoes',array[]::text[],1,false);
    raise exception 'store registered operator referrals export'; exception when insufficient_privilege then null; end;
end $$;
reset role;
