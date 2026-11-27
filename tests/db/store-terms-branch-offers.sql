-- requires: store-terms-publication.sql
do $$
declare
  v_release public.store_terms_publications; v_matrix public.store_terms_offers; v_matrix_doc public.store_terms_documents;
  v_branch uuid:=gen_random_uuid(); v_signer uuid:=gen_random_uuid(); v_proof uuid:=gen_random_uuid(); v_settings public.stores;
  v_src jsonb; v_unit jsonb; v_claims jsonb;
begin
  select * into strict v_release from public.store_terms_publications where version='1.0' and published_at is not null;
  select * into strict v_matrix_doc from public.store_terms_documents where version=v_release.version and kind='credenciamento';
  select * into strict v_matrix from public.store_terms_offers where document_id=v_matrix_doc.id;
  select * into strict v_settings from public.stores where id=v_matrix.store_id;
  insert into auth.users(id,email) values(v_signer,v_signer||'@example.invalid');
  insert into public.stores(id,name,slug,parent_store_id,person_type,legal_name,cnpj,segment,
    responsible_name,responsible_cpf,responsible_phone,responsible_email,payout_method,payout_destination,payout_pix_key_type)
  values(v_branch,'Filial QA',v_branch::text,v_matrix.store_id,'pj','Filial QA','11444777000161','otica',
    'Responsável da filial QA','52998224725','11999999999',v_signer||'@example.invalid','pix',v_settings.payout_destination,v_settings.payout_pix_key_type);
  insert into public.store_terms_pilot(store_id,enabled) values(v_branch,true);
  insert into public.user_memberships(user_id,store_id,role) values(v_signer,v_branch,'store_admin');
  insert into public.store_terms_representation(id,store_id,representative_id,kind,object_path,status,reviewed_by,reviewed_at)
  values(v_proof,v_branch,v_signer,'procuracao',v_branch||'/'||v_proof||'.pdf','approved',v_release.published_by,now());
  v_src:=(select source from private.store_terms_branch_candidates(v_release.id) where store_id=v_branch);
  if v_src is null or v_src #>> '{variables,unidade.credenciamento_versao}' is not null then
    raise exception 'branch did not await head office acceptance';
  end if;
  v_unit:=jsonb_build_object('store_id',v_branch,'representation_id',v_proof,'rendered_body','Termo da filial QA',
    'commercial_annex','Anexo da filial QA','acceptance_text','Resumo da filial QA');
  v_unit:=v_unit||jsonb_build_object('source_sha256',(
    select source_sha256 from private.store_terms_branch_candidates(v_release.id) where store_id=v_branch
  ));
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  begin
    perform public.install_store_terms_branch(v_release.id,v_release.published_by,v_unit);
    raise exception 'branch could agree before the head office';
  exception when object_not_in_prerequisite_state then null; end;
  reset role;
  insert into public.store_terms_acceptances(store_id,document_id,document_version,document_sha256,
    rendered_body,commercial_annex,accepted_by,representative_name,representative_cpf_masked,representative_role,authority_declaration,ip,user_agent,aal)
  values(v_matrix.store_id,v_matrix_doc.id,v_release.version,v_matrix_doc.body_sha256,v_matrix.rendered_body,v_matrix.commercial_annex,
    v_matrix.representative_id,v_matrix.representative_name,v_matrix.representative_cpf_masked,v_matrix.representative_role,'Concordo','192.0.2.1','QA','aal2');
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_release.published_by);
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  v_src:=public.store_terms_branch_sources(v_release.id)->0;
  if v_src #>> '{variables,unidade.credenciamento_versao}' is distinct from v_release.version
    or v_src #>> '{variables,unidade.matriz}' is distinct from v_settings.name
    or v_src #>> '{variables,anexo1.pix_titular}' is distinct from v_settings.legal_name then
    raise exception 'branch did not load its head office agreement and verified destination';
  end if;
  reset role;
  v_unit:=v_unit||jsonb_build_object('source_sha256',v_src->>'source_sha256');
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  perform public.install_store_terms_branch(v_release.id,v_release.published_by,v_unit);
  perform public.install_store_terms_branch(v_release.id,v_release.published_by,v_unit);
  reset role;
  if (select count(*) from public.audit_events where store_id=v_branch and event_type='store.terms_branch_offer_created')<>1 then
    raise exception 'branch offer was not audited exactly once';
  end if;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{sub}',to_jsonb(v_signer::text))::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_branch)::text,true);
  set local role authenticated;
  if public.store_terms_signing_context()->>'annex' is distinct from 'Anexo da filial QA'
    or public.store_terms_signing_context()->>'body' is distinct from 'Termo da filial QA' then
    raise exception 'branch did not receive its own authorized offer';
  end if;
  reset role;
end;
$$;
