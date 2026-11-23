-- A caixa cannot read proposals or private documents, even when broad staff visibility is enabled.
begin;
select set_config('qa.srp.store',gen_random_uuid()::text,true);
select set_config('qa.srp.admin',gen_random_uuid()::text,true);
select set_config('qa.srp.cashier',gen_random_uuid()::text,true);
select set_config('qa.srp.customer',gen_random_uuid()::text,true);
select set_config('qa.srp.application',gen_random_uuid()::text,true);
select set_config('qa.srp.document',gen_random_uuid()::text,true);
select set_config('qa.srp.decision',gen_random_uuid()::text,true);
select set_config('qa.srp.message',gen_random_uuid()::text,true);
select set_config('qa.srp.attachment',gen_random_uuid()::text,true);
select set_config('qa.srp.attachment_path',current_setting('qa.srp.store')||'/'||current_setting('qa.srp.application')||'/'||gen_random_uuid()||'.pdf',true);
insert into auth.users(id,email) values
  (current_setting('qa.srp.admin')::uuid,current_setting('qa.srp.admin')||'@example.invalid'),
  (current_setting('qa.srp.cashier')::uuid,current_setting('qa.srp.cashier')||'@example.invalid');
insert into public.stores(id,name,slug,staff_sees_own_only) values
  (current_setting('qa.srp.store')::uuid,'QA selling read permission','qa-srp-'||current_setting('qa.srp.store'),false);
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
  (current_setting('qa.srp.admin')::uuid,current_setting('qa.srp.store')::uuid,'store_admin',null),
  (current_setting('qa.srp.cashier')::uuid,current_setting('qa.srp.store')::uuid,'store_staff','caixa');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
  (current_setting('qa.srp.customer')::uuid,current_setting('qa.srp.store')::uuid,'QA Customer','52998224725','','',current_setting('qa.srp.admin')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at) values
  (current_setting('qa.srp.application')::uuid,gen_random_uuid(),current_setting('qa.srp.store')::uuid,current_setting('qa.srp.customer')::uuid,10000,1,10000,current_date+30,current_setting('qa.srp.admin')::uuid,now());
insert into public.application_documents(id,store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,uploaded_by) values
  (current_setting('qa.srp.document')::uuid,current_setting('qa.srp.store')::uuid,current_setting('qa.srp.application')::uuid,'identity','qa.pdf','application/pdf',1,current_setting('qa.srp.store')||'/'||current_setting('qa.srp.application')||'/'||current_setting('qa.srp.document')||'.pdf',current_setting('qa.srp.admin')::uuid);
insert into public.application_decisions(id,store_id,application_id,operator_id,action,reason) values
  (current_setting('qa.srp.decision')::uuid,current_setting('qa.srp.store')::uuid,current_setting('qa.srp.application')::uuid,current_setting('qa.srp.admin')::uuid,'needs_information','Internal review details');
insert into public.application_messages(id,application_id,store_id,author_id,author_side,body) values
  (current_setting('qa.srp.message')::uuid,current_setting('qa.srp.application')::uuid,current_setting('qa.srp.store')::uuid,current_setting('qa.srp.admin')::uuid,'operator','Private analyst conversation');
insert into public.application_message_attachments(id,message_id,application_id,store_id,object_path,mime_type,file_size_bytes,uploaded_by) values
  (current_setting('qa.srp.attachment')::uuid,current_setting('qa.srp.message')::uuid,current_setting('qa.srp.application')::uuid,current_setting('qa.srp.store')::uuid,current_setting('qa.srp.attachment_path'),'application/pdf',100,current_setting('qa.srp.admin')::uuid);

select set_config('request.headers','{}',true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.srp.cashier'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare n integer; denied boolean := false; begin
  if (select private.store_can('vender')) then raise exception 'cashier has selling permission'; end if;
  select count(*) into n from public.applications where id=current_setting('qa.srp.application')::uuid;
  if n<>0 then raise exception 'cashier read another staff member proposal'; end if;
  select count(*) into n from public.application_documents where id=current_setting('qa.srp.document')::uuid;
  if n<>0 then raise exception 'cashier read another staff member document'; end if;
  select count(*) into n from public.application_decisions where id=current_setting('qa.srp.decision')::uuid;
  if n<>0 then raise exception 'cashier read a private credit decision'; end if;
  select count(*) into n from public.application_messages where id=current_setting('qa.srp.message')::uuid;
  if n<>0 then raise exception 'cashier read private analyst messages'; end if;
  select count(*) into n from public.application_message_attachments where id=current_setting('qa.srp.attachment')::uuid;
  if n<>0 then raise exception 'cashier read private analyst attachments'; end if;
  update public.applications set proposed_sale_amount_cents=20000 where id=current_setting('qa.srp.application')::uuid;
  get diagnostics n = row_count;
  if n<>0 then raise exception 'cashier updated an application without selling permission'; end if;
  update public.customers set phone='11999999999' where id=current_setting('qa.srp.customer')::uuid;
  get diagnostics n = row_count;
  if n<>0 then raise exception 'cashier updated a customer without selling permission'; end if;
  begin
    perform public.post_application_message(current_setting('qa.srp.application')::uuid,'Cashier should not access analyst discussion');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'cashier posted to a private analyst discussion'; end if;
  denied := false;
  begin
    perform public.post_application_attachment(current_setting('qa.srp.application')::uuid,current_setting('qa.srp.attachment_path'),'application/pdf',100);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'cashier attached a file to a private analyst discussion'; end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.srp.admin'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare n integer; begin
  if (select count(*) from public.applications where id=current_setting('qa.srp.application')::uuid)<>1 then raise exception 'store admin lost proposal visibility'; end if;
  if (select count(*) from public.application_documents where id=current_setting('qa.srp.document')::uuid)<>1 then raise exception 'store admin lost document visibility'; end if;
  if (select count(*) from public.application_decisions where id=current_setting('qa.srp.decision')::uuid)<>1 then raise exception 'store admin lost decision visibility'; end if;
  if (select count(*) from public.application_messages where id=current_setting('qa.srp.message')::uuid)<>1 then raise exception 'store admin lost analyst conversation visibility'; end if;
  if (select count(*) from public.application_message_attachments where id=current_setting('qa.srp.attachment')::uuid)<>1 then raise exception 'store admin lost analyst attachment visibility'; end if;
  update public.applications set proposed_sale_amount_cents=12000,proposed_installment_cents=12000 where id=current_setting('qa.srp.application')::uuid;
  get diagnostics n = row_count;
  if n<>1 then raise exception 'store admin lost proposal edit permission'; end if;
  update public.customers set phone='11988887777' where id=current_setting('qa.srp.customer')::uuid;
  get diagnostics n = row_count;
  if n<>1 then raise exception 'store admin lost customer edit permission'; end if;
end$$;
reset role;
rollback;
