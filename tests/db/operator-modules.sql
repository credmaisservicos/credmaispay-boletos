-- Synthetic fixtures; execute with ON_ERROR_STOP in a transaction and always roll back.
begin;
insert into auth.users(id,email) values
 ('99000000-0000-4000-8000-000000000001','operator-admin@qa.invalid'),
 ('99000000-0000-4000-8000-000000000002','operator-finance@qa.invalid'),
 ('99000000-0000-4000-8000-000000000003','operator-analyst@qa.invalid'),
 ('99000000-0000-4000-8000-000000000004','store@qa.invalid');
insert into public.stores(id,name,slug) values('99000000-0000-4000-8000-000000000010','QA synthetic operator modules','qa-operator-modules-990000000010');
insert into public.user_memberships(user_id,store_id,role) values('99000000-0000-4000-8000-000000000004','99000000-0000-4000-8000-000000000010','store_admin');
insert into public.user_memberships(user_id,role,operator_role) values
 ('99000000-0000-4000-8000-000000000001','operator','admin'),
 ('99000000-0000-4000-8000-000000000002','operator','finance'),
 ('99000000-0000-4000-8000-000000000003','operator','analyst');
-- A completed transfer is counted once and its first observation survives webhook replay.
select set_config('qa.operator.transfer_baseline',(select coalesce(sum(transfer_fee_cents),0)::text from public.asaas_operations where environment='production' and transfer_fee_recorded_at>=date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' and transfer_fee_recorded_at<(date_trunc('month',now() at time zone 'America/Sao_Paulo')+interval '1 month') at time zone 'America/Sao_Paulo'),true);
insert into public.asaas_operations(id,store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,external_reference,result) values
 ('99000000-0000-4000-8000-000000000020','99000000-0000-4000-8000-000000000010','production','transfer','qa-transfer-production','qa-transfer-production',repeat('c',64),100,'qa-transfer-production','{"remoteStatus":"DONE","transferFeeCents":7}'),
 ('99000000-0000-4000-8000-000000000021','99000000-0000-4000-8000-000000000010','sandbox','transfer','qa-transfer-sandbox','qa-transfer-sandbox',repeat('d',64),100,'qa-transfer-sandbox','{"remoteStatus":"DONE","transferFeeCents":90000000000}');
do $$declare v_at timestamptz; begin
 select transfer_fee_recorded_at into v_at from public.asaas_operations where id='99000000-0000-4000-8000-000000000020';
 update public.asaas_operations set result='{"remoteStatus":"DONE","transferFeeCents":99}',transfer_fee_recorded_at=now()+interval '1 month',transfer_fee_cents=99 where id='99000000-0000-4000-8000-000000000020';
 if not exists(select 1 from public.asaas_operations where id='99000000-0000-4000-8000-000000000020' and transfer_fee_cents=7 and transfer_fee_recorded_at=v_at) then raise exception 'transfer replay changed frozen fee'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}',true);
do $$declare v uuid; n integer; begin
 v:=public.save_operator_expense(null,'2026-11-01','administrativo','QA synthetic expense',101,'paid');
 perform public.save_operator_expense(v,'2026-11-01','administrativo','QA synthetic edited',102,'paid');
 select count(*) into n from public.operator_expenses where id=v and amount_cents=102;
 if n<>1 then raise exception 'expense update failed'; end if;
 begin
  perform public.save_operator_expense(null,'2026-11-02','administrativo','QA invalid',1,'paid');
  raise exception 'invalid competence accepted';
 exception when check_violation or invalid_parameter_value then null; end;
 begin
  perform public.save_operator_expense(null,'2026-11-01','administrativo','QA invalid',-1,'paid');
  raise exception 'negative expense accepted';
 exception when check_violation or invalid_parameter_value then null; end;
 v:=public.save_operator_prospect(null,'QA Synthetic store','Contato comercial QA','99000000-0000-4000-8000-000000000001','new','2026-11-10','Sem documentos');
 perform public.save_operator_prospect(v,'QA Synthetic store','Contato comercial QA','99000000-0000-4000-8000-000000000001','lost',null,'Encerrado');
 if not exists(select 1 from public.operator_prospects where id=v and stage='lost') then raise exception 'prospect update failed'; end if;
 begin
  perform public.save_operator_prospect(null,'QA invalid owner','Contato','99000000-0000-4000-8000-000000000003','new',null,'');
  raise exception 'unauthorized owner accepted';
 exception when invalid_parameter_value then null; end;
 perform public.operator_treasury_summary('2026-11-01');
 if (public.operator_treasury_summary(date_trunc('month',now() at time zone 'America/Sao_Paulo')::date)->>'transfer_fees_cents')::bigint<>current_setting('qa.operator.transfer_baseline')::bigint+7 then raise exception 'transfer summary double counted, omitted production fee or included sandbox'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}',true);
do $$ begin
 if exists(select 1 from public.operator_prospects) then raise exception 'finance read commercial data'; end if;
 perform public.operator_treasury_summary('2026-11-01');
 begin
  perform public.save_operator_prospect(null,'QA denied','Contato','99000000-0000-4000-8000-000000000001','new',null,'');
  raise exception 'finance changed prospects';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}',true);
do $$ begin
 if exists(select 1 from public.operator_expenses) then raise exception 'analyst read finance data'; end if;
 begin
  perform public.save_operator_expense(null,'2026-11-01','administrativo','QA denied',1,'paid');
  raise exception 'analyst changed costs';
 exception when insufficient_privilege then null; end;
 begin
  perform public.operator_treasury_summary('2026-11-01');
  raise exception 'analyst read treasury';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}',true);
do $$ begin
 if exists(select 1 from public.operator_expenses) or exists(select 1 from public.operator_prospects) then raise exception 'store read operator records'; end if;
 begin
  perform public.save_operator_expense(null,'2026-11-01','administrativo','QA store denied',1,'paid');
  raise exception 'store changed costs';
 exception when insufficient_privilege then null; end;
 begin
  perform public.save_operator_prospect(null,'QA store denied','Contato','99000000-0000-4000-8000-000000000001','new',null,'');
  raise exception 'store changed prospects';
 exception when insufficient_privilege then null; end;
 begin
  perform public.operator_treasury_summary('2026-11-01');
  raise exception 'store read treasury';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ begin
 begin
  perform public.operator_treasury_summary('2026-11-01');
  raise exception 'anon read treasury';
 exception when insufficient_privilege then null; end;
 begin
  perform public.save_operator_expense(null,'2026-11-01','administrativo','QA anon denied',1,'paid');
  raise exception 'anon changed costs';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
