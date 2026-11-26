do $$
declare
  v_unit_a uuid:=gen_random_uuid();
  v_unit_b uuid:=gen_random_uuid();
  v_owner_a uuid:=gen_random_uuid();
  v_owner_b uuid:=gen_random_uuid();
  v_admin uuid:=gen_random_uuid();
  v_document uuid;
  v_hash text;
  v_acceptance uuid;
begin
  insert into auth.users(id,email) values(v_owner_a,v_owner_a||'@example.invalid'),
    (v_owner_b,v_owner_b||'@example.invalid'),(v_admin,v_admin||'@example.invalid');
  insert into public.stores(id,slug,name) values(v_unit_a,'terms-qa-'||v_unit_a,'Unidade A'),
    (v_unit_b,'terms-qa-'||v_unit_b,'Unidade B');
  insert into public.user_memberships(user_id,store_id,role)
  values(v_owner_a,v_unit_a,'store_admin'),(v_owner_b,v_unit_b,'store_admin');
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin');
  insert into public.store_terms_pilot(store_id,enabled) values(v_unit_a,true);
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by)
  values('credenciamento','1.0','Contrato QA','Texto de teste',current_date,v_admin)
  returning id,body_sha256 into v_document,v_hash;
  if v_hash is distinct from encode(extensions.digest('Texto de teste','sha256'),'hex') then
    raise exception 'published text hash does not reflect the saved bytes';
  end if;
  begin
    update public.store_terms_documents set body='Texto alterado' where id=v_document;
    raise exception 'published text is mutable';
  exception when object_not_in_prerequisite_state then null; end;
  begin
    delete from public.store_terms_documents where id=v_document;
    raise exception 'published text can be deleted';
  exception when object_not_in_prerequisite_state then null; end;
  insert into public.store_terms_acceptances(store_id,document_id,document_version,document_sha256,
    rendered_body,commercial_annex,accepted_by,representative_name,representative_cpf_masked,representative_role,authority_declaration,ip,user_agent,aal)
  values(v_unit_a,v_document,'1.0',v_hash,'Texto aceito QA','Anexo QA',v_owner_a,'Responsável QA','***.123.456-**',
    'Responsável','Declaro possuir poderes.','192.0.2.10','QA','aal2') returning id into v_acceptance;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner_a)::text,true);
  set local role authenticated;
  if not exists(select 1 from public.store_terms_acceptances where id=v_acceptance)
    or not exists(select 1 from public.store_terms_documents where id=v_document) then
    raise exception 'the pilot store cannot see its own terms';
  end if;
  if has_table_privilege('authenticated','public.store_terms_acceptances','INSERT') then
    raise exception 'the browser can insert unverified evidence';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner_b)::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_unit_a)::text,true);
  if exists(select 1 from public.store_terms_acceptances where id=v_acceptance)
    or exists(select 1 from public.store_terms_documents where id=v_document) then
    raise exception 'another unit saw the pilot terms using a forged unit header';
  end if;
  reset role;
end;
$$;
