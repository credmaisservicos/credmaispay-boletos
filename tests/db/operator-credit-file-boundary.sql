-- requires: store-modules.sql
select set_config('qa.credit_file.finance',gen_random_uuid()::text,true);
select set_config('qa.credit_file.analyst',gen_random_uuid()::text,true);
select set_config('qa.credit_file.document',gen_random_uuid()::text,true);
select set_config('qa.credit_file.path',current_setting('qa.sm.store_a')||'/'||current_setting('qa.sm.app')||'/synthetic.pdf',true);
select set_config('qa.credit_file.attachment_path',current_setting('qa.sm.store_a')||'/'||current_setting('qa.sm.app')||'/'||gen_random_uuid()||'.pdf',true);
select set_config('qa.credit_file.message',gen_random_uuid()::text,true);
insert into auth.users(id,email) values
  (current_setting('qa.credit_file.finance')::uuid,'file-finance@example.invalid'),
  (current_setting('qa.credit_file.analyst')::uuid,'file-analyst@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values
  (current_setting('qa.credit_file.finance')::uuid,'operator','finance'),
  (current_setting('qa.credit_file.analyst')::uuid,'operator','analyst');
insert into storage.objects(bucket_id,name) values('application-documents',current_setting('qa.credit_file.path'));
insert into public.application_documents(id,store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,uploaded_by)
values(current_setting('qa.credit_file.document')::uuid,current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.app')::uuid,
  'identity','synthetic.pdf','application/pdf',100,current_setting('qa.credit_file.path'),current_setting('qa.sm.user_a')::uuid);
insert into public.document_ai_prechecks(document_id,store_id,application_id,status)
values(current_setting('qa.credit_file.document')::uuid,current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.app')::uuid,'attention');
insert into public.document_reviews(document_id,store_id,application_id,issue)
values(current_setting('qa.credit_file.document')::uuid,current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.app')::uuid,'Synthetic file review');
insert into public.application_messages(id,application_id,store_id,author_id,author_side,body)
values(current_setting('qa.credit_file.message')::uuid,current_setting('qa.sm.app')::uuid,current_setting('qa.sm.store_a')::uuid,
  current_setting('qa.sm.operator')::uuid,'operator','Synthetic attachment message');
insert into public.application_message_attachments(message_id,application_id,store_id,object_path,mime_type,file_size_bytes,uploaded_by)
values(current_setting('qa.credit_file.message')::uuid,current_setting('qa.sm.app')::uuid,current_setting('qa.sm.store_a')::uuid,
  current_setting('qa.credit_file.attachment_path'),'application/pdf',100,current_setting('qa.sm.operator')::uuid);

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.credit_file.finance'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_doc uuid:=current_setting('qa.credit_file.document')::uuid; v_app uuid:=current_setting('qa.sm.app')::uuid; begin
  if exists(select 1 from public.application_documents where id=v_doc) or exists(select 1 from public.application_message_attachments where application_id=v_app)
    or exists(select 1 from public.document_reviews where document_id=v_doc) or exists(select 1 from public.document_ai_prechecks where document_id=v_doc)
    or exists(select 1 from storage.objects where bucket_id='application-documents' and name=current_setting('qa.credit_file.path')) then
    raise exception 'finance read restricted credit evidence'; end if;
  if not exists(select 1 from public.application_messages where id=current_setting('qa.credit_file.message')::uuid) then
    raise exception 'finance lost the existing text conversation'; end if;
  begin perform public.audit_document_access(v_doc); raise exception 'finance forged a document read audit'; exception when insufficient_privilege then null; end;
  begin perform public.application_document_access(v_app); raise exception 'finance read restricted document audit'; exception when insufficient_privilege then null; end;
  begin perform public.post_application_attachment(v_app,current_setting('qa.sm.store_a')||'/'||v_app||'/'||gen_random_uuid()||'.pdf','application/pdf',100);
    raise exception 'finance posted a credit attachment'; exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.credit_file.analyst'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_doc uuid:=current_setting('qa.credit_file.document')::uuid; v_app uuid:=current_setting('qa.sm.app')::uuid; begin
  if not exists(select 1 from public.application_documents where id=v_doc) or not exists(select 1 from public.application_message_attachments where application_id=v_app)
    or not exists(select 1 from public.document_reviews where document_id=v_doc) or not exists(select 1 from public.document_ai_prechecks where document_id=v_doc) then
    raise exception 'credit operator lost evidence visibility'; end if;
  if exists(select 1 from storage.objects where bucket_id='application-documents' and name=current_setting('qa.credit_file.path')) then
    raise exception 'credit operator bypassed audited file route via Storage'; end if;
  perform public.audit_document_access(v_doc);
  if not exists(select 1 from public.application_document_access(v_app) where actor_kind='operator' and actor='file-analyst@example.invalid') then
    raise exception 'authorized file opening was not audited'; end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_app uuid:=current_setting('qa.sm.app')::uuid; begin
  if not exists(select 1 from public.application_documents where id=current_setting('qa.credit_file.document')::uuid)
    or not exists(select 1 from public.application_message_attachments where application_id=v_app) then raise exception 'store owner lost scoped evidence'; end if;
  if not exists(select 1 from public.application_document_access(v_app) where actor_kind='operator' and actor='CredMaisPay') then
    raise exception 'store audit lost scope or disclosed operator identity'; end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_b'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if exists(select 1 from public.application_documents where id=current_setting('qa.credit_file.document')::uuid) then
    raise exception 'unrelated store read evidence'; end if;
  begin perform public.audit_document_access(current_setting('qa.credit_file.document')::uuid);
    raise exception 'unrelated store could audit file'; exception when insufficient_privilege then null; end;
end $$;
reset role;
