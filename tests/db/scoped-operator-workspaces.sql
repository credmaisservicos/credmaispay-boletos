-- requires: scoped-operator-memberships.sql
select set_config('qa.work.part',gen_random_uuid()::text,true);
select set_config('qa.work.ticket',gen_random_uuid()::text,true);
select set_config('qa.work.finance_ticket',gen_random_uuid()::text,true);
select set_config('qa.work.doc',gen_random_uuid()::text,true);
select set_config('qa.work.path',current_setting('qa.sm.store_a')||'/'||current_setting('qa.sm.app')||'/'||current_setting('qa.work.doc')||'.pdf',true);
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents,status)
values(current_setting('qa.work.part')::uuid,current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,1,
  (now() at time zone 'America/Sao_Paulo')::date-5,10000,'issued');
insert into public.support_tickets(id,store_id,category,subject,created_by) values
  (current_setting('qa.work.ticket')::uuid,current_setting('qa.sm.store_a')::uuid,'acesso','Acesso CPF 190.000.000-01',current_setting('qa.sm.user_a')::uuid),
  (current_setting('qa.work.finance_ticket')::uuid,current_setting('qa.sm.store_a')::uuid,'repasse','Financeiro QA',current_setting('qa.sm.user_a')::uuid);
insert into public.support_messages(ticket_id,store_id,author_id,from_operator,body)
values(current_setting('qa.work.ticket')::uuid,current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.user_a')::uuid,false,'Cadastro 19000000001 com dúvida.');
insert into public.application_documents(id,store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,uploaded_by)
values(current_setting('qa.work.doc')::uuid,current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.app')::uuid,'identity','scoped.pdf',
  'application/pdf',100,current_setting('qa.work.path'),current_setting('qa.sm.user_a')::uuid);

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.opfn.collection'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_result jsonb; v_id uuid; begin
  v_result:=public.operator_function_collection(1);
  if v_result#>>'{items,0,installment_id}' is distinct from current_setting('qa.work.part') or v_result::text like '%19000000001%' then
    raise exception 'collection scope wrong or raw CPF included: %',v_result;end if;
  v_id:=public.record_collection_contact(current_setting('qa.sm.sale')::uuid,current_setting('qa.work.part')::uuid,'phone','no_answer',null,null);
  if v_id is null then raise exception 'collection contact not recorded';end if;
  begin perform public.operator_function_support(1,null); raise exception 'collection accessed support'; exception when insufficient_privilege then null; end;
  begin perform public.operator_function_audit(1,null); raise exception 'collection accessed audit'; exception when insufficient_privilege then null; end;
  begin perform public.authorize_operator_function_audit_document(current_setting('qa.work.doc')::uuid); raise exception 'collection opened document'; exception when insufficient_privilege then null; end;
  begin perform public.cancel_agreement(gen_random_uuid(),'Synthetic reason'); raise exception 'collection received finance actions'; exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.opfn.support'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_panel jsonb; v_ticket uuid:=current_setting('qa.work.ticket')::uuid; begin
  v_panel:=public.operator_function_support(1,v_ticket);
  if not (v_panel#>>'{ticket,can_reply}')::boolean or v_panel::text like '%19000000001%' or v_panel::text like '%190.000.000-01%' then
    raise exception 'support did not mask CPF or lost reply access: %',v_panel;end if;
  if public.operator_function_support(1,current_setting('qa.work.finance_ticket')::uuid) is not null
    or public.operator_function_reply_support(current_setting('qa.work.finance_ticket')::uuid,'Ineligible reply QA') then raise exception 'finance case escaped support isolation';end if;
  if not public.operator_function_reply_support(v_ticket,'Resposta pelo painel') or public.operator_function_reply_support(v_ticket,'Duplicate QA') then
    raise exception 'support reply failed or was duplicated';end if;
  begin perform public.operator_function_collection(1); raise exception 'support accessed collection'; exception when insufficient_privilege then null; end;
  begin perform public.record_collection_contact(current_setting('qa.sm.sale')::uuid,null,'phone','no_answer',null,null);
    raise exception 'support recorded collection activity'; exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.opfn.auditor'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_panel jsonb; v_doc uuid:=current_setting('qa.work.doc')::uuid; begin
  v_panel:=public.operator_function_audit(1,current_setting('qa.sm.app')::uuid);
  if v_panel#>>'{application,cpf}' is distinct from '19000000001' or v_panel#>>'{items,0,id}' is distinct from v_doc::text
    or v_panel::text like '%'||current_setting('qa.work.path')||'%' then raise exception 'auditor evidence projection invalid: %',v_panel;end if;
  if exists(select 1 from public.application_documents where id=v_doc) or exists(select 1 from public.audit_events) then raise exception 'auditor inherited raw legacy tables';end if;
  if public.authorize_operator_function_audit_document(v_doc) is distinct from current_setting('qa.work.path') then raise exception 'auditor did not authorize exact file';end if;
  begin perform public.operator_function_reply_support(current_setting('qa.work.ticket')::uuid,'Review'); raise exception 'auditor mutated a support case'; exception when insufficient_privilege then null; end;
  begin perform public.record_collection_contact(current_setting('qa.sm.sale')::uuid,null,'phone','no_answer',null,null);
    raise exception 'auditor recorded collection activity'; exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if not exists(select 1 from public.application_document_access(current_setting('qa.sm.app')::uuid) where actor_kind='operator' and actor='CredCompras') then
    raise exception 'scoped audit download lost store history or operator privacy';end if;
end $$;
reset role;
