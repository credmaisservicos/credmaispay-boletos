do $$
declare
  v_owner uuid:=gen_random_uuid();
  v_other_owner uuid:=gen_random_uuid();
  v_first uuid:=gen_random_uuid();
  v_second uuid:=gen_random_uuid();
  v_store uuid:=gen_random_uuid();
  v_branch uuid:=gen_random_uuid();
  v_other_store uuid:=gen_random_uuid();
  v_request uuid;
  v_claim uuid;
  v_operation uuid:=gen_random_uuid();
  v_proof text;
  v_read jsonb;
  v_claims jsonb:=jsonb_build_object('role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
  v_old_key text:='anterior@example.invalid';
  v_new_key text:='recebimento-qa@example.invalid';
begin
  insert into auth.users(id,email) select u,u::text||'@example.invalid' from unnest(array[v_owner,v_other_owner,v_first,v_second]) u;
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  select gen_random_uuid(),u,'verified','totp',now(),now() from unnest(array[v_owner,v_other_owner,v_first,v_second]) u;
  insert into public.stores(id,name,slug,person_type,owner_cpf,responsible_email,responsible_phone,payout_method,payout_destination,payout_pix_key_type)
  values(v_store,'Matriz Pix QA','pix-root-'||v_store,'pf','52998224725','aviso-qa@example.invalid','11900000000','pix',v_old_key,'EMAIL'),
    (v_other_store,'Outra loja QA','pix-other-'||v_other_store,'pf','11144477735','outra-qa@example.invalid','11900000001','pix',v_old_key,'EMAIL');
  insert into public.stores(id,name,slug,parent_store_id,payout_method,payout_destination,payout_pix_key_type)
  values(v_branch,'Filial Pix QA','pix-branch-'||v_branch,v_store,'pix',v_old_key,'EMAIL');
  insert into public.user_memberships(user_id,role,store_id) values(v_owner,'store_admin',v_store),(v_other_owner,'store_admin',v_other_store);
  insert into public.store_branch_access(user_id,store_id,role) values(v_owner,v_branch,'store_admin');
  insert into public.user_memberships(user_id,role,operator_role) values(v_first,'operator','admin'),(v_second,'operator','finance');

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_owner,'amr','[]'::jsonb))::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  begin
    perform public.request_store_pix_change('EMAIL',v_new_key);
    raise exception 'a loja pediu a troca com MFA antigo';
  exception when sqlstate '28000' then null; end;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_owner))::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_branch)::text,true);
  if public.request_store_pix_change('EMAIL',v_new_key) is distinct from 'parent_required' then
    raise exception 'a filial conseguiu substituir a conta da matriz';
  end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  if public.request_store_pix_change('CPF','11144477735') is distinct from 'owner_mismatch' then
    raise exception 'a troca aceitou CPF de terceiro';
  end if;
  if public.request_store_pix_change('EMAIL',v_new_key) is distinct from 'requested' then
    raise exception 'a matriz com MFA recente não conseguiu registrar uma solicitação';
  end if;
  v_read:=public.store_pix_change_status();
  v_request:=(v_read->>'id')::uuid;
  if v_request is null or v_read->>'status' is distinct from 'ownership_pending' or strpos(v_read::text,v_new_key)>0 then
    raise exception 'a nova chave saiu da conferência ou foi exposta pelo painel';
  end if;
  if public.request_store_pix_change('CPF','52998224725') is distinct from 'pending_exists' then
    raise exception 'a loja abriu duas trocas para a mesma conta';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_other_owner))::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other_store)::text,true);
  if public.contest_store_pix_change(v_request) or public.store_pix_change_status()->>'id' is not null then
    raise exception 'outra loja acessou a solicitação';
  end if;
  begin
    perform public.read_store_pix_change_verification(v_request);
    raise exception 'a sessão de loja conseguiu ler a chave e o documento integrais';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_first))::text,true);
  if public.approve_store_pix_change(v_request) is distinct from 'ownership_pending' then
    raise exception 'o financeiro aprovou a chave sem prova de titularidade';
  end if;
  begin
    perform public.set_store_payout_destination(v_store,'pix',v_new_key,'EMAIL');
    raise exception 'o setter anterior burlou a dupla aprovação';
  exception when sqlstate 'P0D03' then null; end;
  reset role;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_read:=public.read_store_pix_change_verification(v_request);
  v_proof:=v_read->>'proof';
  if v_read->>'key' is distinct from v_new_key or v_read->>'document' is distinct from '52998224725' or v_proof is null then
    raise exception 'o vínculo da chave com o titular divergiu do cadastro';
  end if;
  if public.confirm_store_pix_change_verification(v_request,repeat('f',64)) then
    raise exception 'a confirmação aceitou prova de outra conta';
  end if;
  reset role;
  update public.stores set responsible_email='contato-alterado-qa@example.invalid' where id=v_store;
  set local role service_role;
  if public.confirm_store_pix_change_verification(v_request,v_proof)
    or public.read_store_pix_change_verification(v_request) is not null then
    raise exception 'a confirmação aceitou um cadastro que mudou desde o pedido';
  end if;
  reset role;
  update public.stores set responsible_email='aviso-qa@example.invalid' where id=v_store;
  set local role service_role;
  if public.confirm_store_pix_change_verification(v_request,v_proof) is distinct from true then
    raise exception 'a prova do titular não foi registrada';
  end if;
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_first))::text,true);
  if public.approve_store_pix_change(v_request) is distinct from 'awaiting_second' then
    raise exception 'o primeiro aval não foi registrado';
  end if;
  if public.approve_store_pix_change(v_request) is distinct from 'own_request' then
    raise exception 'o primeiro operador conseguiu completar os dois avais';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_second))::text,true);
  if public.approve_store_pix_change(v_request) is distinct from 'notices_pending' then
    raise exception 'o segundo operador não conseguiu aprovar a mesma troca';
  end if;
  if public.activate_store_pix_change(v_request) is distinct from 'notices_pending' then
    raise exception 'dois avais liberaram a chave antes dos avisos';
  end if;
  begin
    perform public.finish_store_pix_change_notice(v_request,'email',gen_random_uuid(),'accepted');
    raise exception 'o operador conseguiu marcar o envio como aceito sem prova';
  exception when insufficient_privilege then null; end;
  reset role;

  if (select payout_destination from public.stores where id=v_store) is distinct from v_old_key then
    raise exception 'a conta registrada mudou antes da liberação';
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_claim:=gen_random_uuid();
  v_read:=public.claim_store_pix_change_notice(v_request,'email',v_claim);
  if v_read->>'recipient' is distinct from 'aviso-qa@example.invalid' then
    raise exception 'o aviso não usa o contato cadastrado da loja';
  end if;
  if public.claim_store_pix_change_notice(v_request,'email',gen_random_uuid()) is not null then
    raise exception 'dois trabalhadores reservaram o mesmo envio';
  end if;
  if public.finish_store_pix_change_notice(v_request,'email',gen_random_uuid(),'accepted') then
    raise exception 'outro trabalhador confirmou um envio alheio';
  end if;
  if public.finish_store_pix_change_notice(v_request,'email',v_claim,'accepted') is distinct from true then
    raise exception 'a aceitação do e-mail não foi registrada';
  end if;
  reset role;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_second))::text,true);
  set local role authenticated;
  if public.activate_store_pix_change(v_request) is distinct from 'notices_pending' then
    raise exception 'um único canal iniciou o prazo';
  end if;
  reset role;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_claim:=gen_random_uuid();
  perform public.claim_store_pix_change_notice(v_request,'whatsapp',v_claim);
  if public.finish_store_pix_change_notice(v_request,'whatsapp',v_claim,'unknown') is distinct from true then
    raise exception 'a resposta inconclusiva não foi registrada';
  end if;
  if public.claim_store_pix_change_notice(v_request,'whatsapp',gen_random_uuid()) is not null then
    raise exception 'o provedor recebeu uma segunda tentativa sem desfecho da primeira';
  end if;
  reset role;
  if private.store_pix_change_hold_until(v_request) is not null then
    raise exception 'resposta inconclusiva iniciou o prazo';
  end if;
  -- Model a different provider response for the same fixture, without sending external messages.
  update private.store_pix_change_notices set status='failed' where request_id=v_request and channel='whatsapp';
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_claim:=gen_random_uuid();
  v_read:=public.claim_store_pix_change_notice(v_request,'whatsapp',v_claim);
  if v_read->>'recipient' is distinct from '11900000000'
    or public.finish_store_pix_change_notice(v_request,'whatsapp',v_claim,'accepted') is distinct from true then
    raise exception 'a falha segura não pôde ser reenviada ao WhatsApp cadastrado';
  end if;
  reset role;

  update private.store_pix_change_notices set accepted_at=now()-interval '25 hours' where request_id=v_request and channel='email';
  if private.store_pix_change_hold_until(v_request) is distinct from now()+interval '24 hours' then
    raise exception 'o prazo não começou com o aviso mais recente';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_second))::text,true);
  set local role authenticated;
  if public.activate_store_pix_change(v_request) is distinct from 'contest_period' then
    raise exception 'a chave foi liberada dentro das 24 horas';
  end if;
  reset role;

  update private.store_pix_change_notices set accepted_at=now()-interval '25 hours' where request_id=v_request;
  update private.store_pix_changes set checked_at=now()-interval '6 minutes' where id=v_request;
  insert into public.store_terms_pilot(store_id,enabled) values(v_branch,true);
  set local role authenticated;
  if public.activate_store_pix_change(v_request) is distinct from 'protected_terms' then
    raise exception 'a troca mudou o destino de uma filial com condições de credenciamento protegidas';
  end if;
  reset role;
  delete from public.store_terms_pilot where store_id=v_branch;
  set local role authenticated;
  if public.activate_store_pix_change(v_request) is distinct from 'ownership_pending' then
    raise exception 'a prova externa vencida liberou a chave';
  end if;
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.confirm_store_pix_change_verification(v_request,v_proof) is distinct from true then
    raise exception 'a prova de titularidade não pôde ser renovada';
  end if;
  reset role;

  insert into public.asaas_operations(id,store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,external_reference,state)
  values(v_operation,v_branch,'sandbox','transfer',v_operation::text,v_operation::text,repeat('a',64),100,v_operation::text,'uncertain');
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_second))::text,true);
  set local role authenticated;
  if public.activate_store_pix_change(v_request) is distinct from 'transfer_in_progress' then
    raise exception 'a troca ignorou uma transferência incerta da filial';
  end if;
  reset role;
  update public.asaas_operations set state='closed' where id=v_operation;
  set local role authenticated;
  if public.activate_store_pix_change(v_request) is distinct from 'activated' then
    raise exception 'a operação protegida não aplicou a troca após todas as condições';
  end if;
  if public.activate_store_pix_change(v_request) is distinct from 'changed' then
    raise exception 'a troca foi aplicada mais de uma vez';
  end if;
  reset role;
  if (select count(*) from public.stores where id in (v_store,v_branch) and payout_destination=v_new_key and payout_pix_key_type='EMAIL')<>2
    or (select payout_destination from public.stores where id=v_other_store) is distinct from v_old_key then
    raise exception 'a troca não atualizou só a matriz e a filial vinculada';
  end if;
  if not exists(select 1 from private.dual_approvals where object_id=v_request and requested_by=v_first and approved_by=v_second)
    or not exists(select 1 from public.audit_events where store_id=v_store and event_type='store.pix_change_activated' and actor_id=v_second)
    or exists(select 1 from public.audit_events where store_id=v_store and details::text like '%'||v_new_key||'%') then
    raise exception 'a trilha perdeu os avais ou expôs a chave';
  end if;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_owner))::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  if public.request_store_pix_change('CPF','52998224725') is distinct from 'requested' then
    raise exception 'um pedido encerrado bloqueou nova troca';
  end if;
  reset role;
  select id into strict v_request from private.store_pix_changes where store_id=v_store and activated_at is null;
  set local role authenticated;
  if public.contest_store_pix_change(v_request) is distinct from true then
    raise exception 'a loja não conseguiu interromper a própria troca';
  end if;
  reset role;
  if not exists(select 1 from private.store_pix_changes where id=v_request and contested_at is not null)
    or (select payout_destination from public.stores where id=v_store) is distinct from v_new_key then
    raise exception 'a contestação alterou a chave atual ou perdeu o registro';
  end if;
end;
$$;
