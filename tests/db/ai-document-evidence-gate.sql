-- requires: audit-remediations.sql
-- The database must reject incomplete/unread evidence even if the worker writes an approving opinion.
insert into public.application_documents(store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,statement_month,uploaded_by)
select a.store_id,a.id,d.document_type,d.file_name,'application/pdf',1000,a.store_id||'/'||a.id||'/'||d.file_name,d.statement_month,a.created_by
from public.applications a
cross join (values
  ('identity','identity.pdf',null::date),
  ('address','address.pdf',null::date),
  ('bank_statement','statement-previous-1.pdf',(date_trunc('month',current_date)-interval '1 month')::date),
  ('bank_statement','statement-previous-2.pdf',(date_trunc('month',current_date)-interval '2 months')::date),
  ('payslip','payslip.pdf',null::date)
) d(document_type,file_name,statement_month)
where a.id=current_setting('qa.audit.app_b')::uuid;

update public.platform_settings set auto_approve_enabled=true,auto_approve_max_cents=1000000,auto_approve_min_paid=100 where singleton;
insert into public.application_ai_reviews(application_id,store_id,recommendation,summary,model,documents_ok,documents_read_complete)
select a.id,a.store_id,'approve','QA evidence gate','qa',true,false
from public.applications a where a.id=current_setting('qa.audit.app_b')::uuid;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare v text; begin
  v:=public.auto_approve_application(current_setting('qa.audit.app_b')::uuid);
  if v<>'documentos' then raise exception 'AI approval passed when document reading was incomplete: %',v; end if;

  update public.application_ai_reviews set documents_read_complete=true where application_id=current_setting('qa.audit.app_b')::uuid;
  v:=public.auto_approve_application(current_setting('qa.audit.app_b')::uuid);
  if v='documentos' then raise exception 'complete, read evidence was rejected by the evidence gate'; end if;

  delete from public.application_documents where application_id=current_setting('qa.audit.app_b')::uuid and document_type='identity' and active;
  v:=public.auto_approve_application(current_setting('qa.audit.app_b')::uuid);
  if v<>'documentos' then raise exception 'AI approval passed after required active identity was removed: %',v; end if;
end$$;
reset role;
select 'QA_AI_DOCUMENT_EVIDENCE_GATE_PASS';
