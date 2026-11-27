do $$
declare
  v_first uuid:=gen_random_uuid();
  v_second uuid:=gen_random_uuid();
  v_store uuid:=gen_random_uuid();
  v_signer uuid:=gen_random_uuid();
  v_proof uuid:=gen_random_uuid();
  v_release uuid;
  v_package jsonb;
  v_claims jsonb;
  v_sources jsonb;
  v_units jsonb;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into auth.users(id,email) values (v_first,v_first||'@example.invalid'),(v_second,v_second||'@example.invalid'),(v_signer,v_signer||'@example.invalid');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values (gen_random_uuid(),v_first,'verified','totp',now(),now()),(gen_random_uuid(),v_second,'verified','totp',now(),now());
  insert into public.user_memberships(user_id,role,operator_role) values (v_first,'operator','admin'),(v_second,'operator','admin');
  insert into public.stores(id,name,slug,person_type,cnpj,legal_name,segment,responsible_name,responsible_cpf,responsible_phone,
    responsible_email,payout_method,payout_destination,payout_pix_key_type,setup_fee_cents,billing_start_on)
  values (v_store,'Loja QA','terms-publication-qa-'||v_store,'pj','11222333000181','Loja QA','pneus','Responsável QA',
    '52998224725','11999999999',v_signer||'@example.invalid','pix','11222333000181','CNPJ',0,v_today+7);
  insert into public.user_memberships(user_id,role,store_id) values (v_signer,'store_admin',v_store);
  insert into public.store_terms_pilot(store_id,enabled) values (v_store,true);
  select jsonb_agg(jsonb_build_object('kind',kind,'title','Documento '||kind,'body','Texto QA '||kind)) into v_package
  from unnest(array['credenciamento','condicoes_comerciais','antecipacao','conferencia_fraude','dados_pessoais','plataforma_api',
    'b2b','adesao_unidade','responsabilidade_acesso','texto_tela_aceite','aviso_alteracao','encerramento']) as kind;
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_first,
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  begin
    perform public.propose_store_terms_publication('1.0',v_today,v_package);
    raise exception 'stale MFA could propose a publication';
  exception when invalid_authorization_specification then null; end;
  v_claims:=jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))));
  perform set_config('request.jwt.claims',v_claims::text,true);
  begin
    perform public.propose_store_terms_publication('1.0',v_today,v_package - 0);
    raise exception 'an incomplete package was accepted';
  exception when invalid_parameter_value then null; end;
  v_release:=public.propose_store_terms_publication('1.0',v_today,v_package);
  begin
    perform public.publish_store_terms(v_release);
    raise exception 'the author could approve their own request';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{sub}',to_jsonb(v_second::text))::text,true);
  begin
    perform public.publish_store_terms(v_release);
    raise exception 'an unverified release was published';
  exception when object_not_in_prerequisite_state then null; end;
  if exists(select 1 from public.store_terms_documents where version='1.0') then
    raise exception 'documents were visible before publication';
  end if;
  reset role;
  update public.platform_settings set beneficiary_cnpj='00000000000191', beneficiary_legal_name='Credora QA',
    beneficiary_address='Rua QA, 1',support_email='suporte@example.invalid',support_phone='11999999999' where singleton;
  insert into private.store_terms_release_clearances(publication_id,creditor_cnpj)
  values (v_release,'00000000000191');
  set local role authenticated;
  begin
    perform public.publish_store_terms(v_release);
    raise exception 'published without a signable package for the pilot unit';
  exception when object_not_in_prerequisite_state then null; end;
  reset role;
  insert into public.store_terms_representation(id,store_id,representative_id,kind,object_path,status,reviewed_by,reviewed_at)
  values (v_proof,v_store,v_signer,'procuracao',v_store||'/'||v_proof||'.pdf','approved',v_second,now());
  set local role authenticated;
  v_sources:=public.store_terms_release_sources(v_release);
  if jsonb_array_length(v_sources)<>1 or v_sources #>> '{0,variables,anexo1.pix_mascarado}' is distinct from '**.***.***/****-81'
    or v_sources #>> '{0,variables,anexo1.pix_titular}' is distinct from 'Loja QA'
    or v_sources #>> '{0,trial_days}' is distinct from '7'
    or v_sources #>> '{0,setup_cents}' is distinct from '0'
    or v_sources #>> '{0,b2b}' is distinct from 'true'
    or v_sources #>> '{0,variables,responsavel.cpf_mascarado}' is distinct from '***.982.247-**'
    or v_sources #>> '{0,variables,anexo1.prazo_contestacao}' is not null then
    raise exception 'the proposal did not get its actual scoped data';
  end if;
  v_units:=jsonb_build_array(jsonb_build_object('store_id',v_store,'representation_id',v_proof,
    'source_sha256',v_sources #>> '{0,source_sha256}','rendered_body','Contrato renderizado QA','commercial_annex','Anexo da unidade QA',
    'acceptance_text','Resumo QA'));
  begin
    perform public.stage_store_terms_release(v_release,v_first,v_units);
    raise exception 'browser was allowed to supply rendered terms';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{sub}',to_jsonb(v_signer::text))::text,true);
  if public.store_terms_release_sources(v_release)<>'[]'::jsonb then raise exception 'store user could inspect release sources'; end if;
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  begin
    perform public.stage_store_terms_release(v_release,v_second,v_units);
    raise exception 'staging used an actor different from the author';
  exception when insufficient_privilege then null; end;
  perform public.stage_store_terms_release(v_release,v_first,v_units);
  begin
    perform public.stage_store_terms_release(v_release,v_first,v_units);
    raise exception 'staged evidence could be overwritten while another administrator reviews';
  exception when object_not_in_prerequisite_state then null; end;
  reset role;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{sub}',to_jsonb(v_second::text))::text,true);
  begin
    update public.stores set setup_fee_cents=1000 where id=v_store;
    set local role authenticated;
    perform public.publish_store_terms(v_release);
    raise exception 'pricing changed after the terms had been prepared';
  exception when object_not_in_prerequisite_state then null; end;
  set local role authenticated;
  perform public.publish_store_terms(v_release);
  if (select count(*) from public.store_terms_documents where version='1.0' and published_by=v_second)<>12 then
    raise exception 'the second administrator did not publish the complete reviewed package';
  end if;
  begin
    perform public.propose_store_terms_publication('2.0',v_today+29,v_package);
    raise exception 'the successor bypassed the notice period';
  exception when invalid_parameter_value then null; end;
  reset role;
  if not exists(select 1 from public.store_terms_offers where store_id=v_store and authority_proof_id=v_proof
    and representative_id=v_signer and commercial_annex='Anexo da unidade QA' and acceptance_text='Resumo QA') then
    raise exception 'the signer did not receive the reviewed unit snapshot';
  end if;
  if not exists(select 1 from public.audit_events where store_id=v_store and actor_id=v_second and event_type='store.terms_published'
    and details->>'publication_id'=v_release::text) then
    raise exception 'publication was not audited for the pilot store';
  end if;
end;
$$;
