do $$
declare
  v_matrix uuid:=gen_random_uuid(); v_branch1 uuid:=gen_random_uuid(); v_branch2 uuid:=gen_random_uuid();
  v_unrelated uuid:=gen_random_uuid(); v_manager uuid:=gen_random_uuid(); v_signer uuid:=gen_random_uuid();
  v_document public.store_terms_documents;
begin
  insert into auth.users(id,email) values(v_manager,v_manager||'@example.invalid'),(v_signer,v_signer||'@example.invalid');
  insert into public.stores(id,name,slug,parent_store_id) values
    (v_matrix,'Matriz QA',v_matrix::text,null),(v_branch1,'Filial 1 QA',v_branch1::text,v_matrix),
    (v_branch2,'Filial 2 QA',v_branch2::text,v_matrix),(v_unrelated,'Outra loja QA',v_unrelated::text,null);
  insert into public.user_memberships(user_id,store_id,role) values(v_manager,v_matrix,'store_admin'),(v_signer,v_branch1,'store_admin');
  insert into private.store_network_admins(store_id,user_id) values(v_matrix,v_manager);
  insert into public.store_terms_pilot(store_id,enabled) values (v_branch1,true),(v_branch2,true),(v_unrelated,true);
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by)
  values('adesao_unidade','1.0','Adesão QA','Termo QA',current_date-1,v_manager) returning * into v_document;
  insert into public.store_terms_acceptances(store_id,document_id,document_version,document_sha256,
    rendered_body,commercial_annex,accepted_by,representative_name,representative_cpf_masked,representative_role,authority_declaration,ip,user_agent,aal)
  values(v_branch1,v_document.id,v_document.version,v_document.body_sha256,'Termo QA','Anexo QA',v_signer,'Representante QA',
    '***.982.247-**','Responsável','Concordo','192.0.2.1','QA','aal2');
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_manager)::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_matrix)::text,true);
  set local role authenticated;
  if (select count(*) from public.store_terms_matrix_history())<>2 or
    not exists(select 1 from public.store_terms_matrix_history() where store_id=v_branch1 and accepted_version='1.0' and acceptance_id is not null) or
    not exists(select 1 from public.store_terms_matrix_history() where store_id=v_branch2 and accepted_version is null and current_version='1.0') then
    raise exception 'matrix view did not show both branches and their own evidence statuses';
  end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_branch1)::text,true);
  if exists(select 1 from public.store_terms_matrix_history()) then raise exception 'branch tab exposed the network report'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_signer)::text,true);
  if exists(select 1 from public.store_terms_matrix_history()) then raise exception 'branch administrator inspected siblings'; end if;
  reset role;
  delete from private.store_network_admins where store_id=v_matrix;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_manager)::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_matrix)::text,true);
  set local role authenticated;
  if exists(select 1 from public.store_terms_matrix_history()) then raise exception 'revoked network manager still saw the network'; end if;
  reset role;
end;
$$;
