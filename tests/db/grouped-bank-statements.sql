-- requires: application-document-storage-capability.sql
insert into storage.objects(bucket_id, name)
select 'application-documents', current_setting('qa.adsc.store') || '/' || current_setting('qa.adsc.seller_app') || '/' || file
from unnest(array['identity.pdf', 'address.pdf', 'income.pdf', 'statements.pdf']) as files(file);

set local role authenticated;
do $$
declare
  app uuid := current_setting('qa.adsc.seller_app')::uuid;
  prefix text := current_setting('qa.adsc.store') || '/' || app::text || '/';
  documents jsonb;
begin
  select jsonb_agg(jsonb_build_object('document_type', d.type, 'file_name', d.file, 'mime_type', 'application/pdf',
    'file_size_bytes', 400, 'object_path', prefix || d.file, 'statement_month', d.month,
    'additional_statement_months', d.extra) order by d.file)
  into documents
  from (values ('identity', 'identity.pdf', null, '{}'::text[]), ('address', 'address.pdf', null, '{}'),
    ('payslip', 'income.pdf', null, '{}'), ('bank_statement', 'statements.pdf', '2026-10-01', array['2026-09-01', '2026-08-01'])) d(type, file, month, extra);

  begin
    perform public.submit_application(app, jsonb_set(documents, '{3,additional_statement_months}', '["2026-09-01", "2026-10-01"]'));
    raise exception 'overlapping statement coverage submitted';
  exception when check_violation then null;
  end;

  perform public.submit_application(app, documents);
  if not exists(select 1 from public.applications where id = app and status = 'submitted') then
    raise exception 'one PDF covering three months should satisfy submission';
  end if;
  if (select count(*) from public.application_documents where application_id = app and active and document_type = 'bank_statement') <> 1
    or not exists(select 1 from public.application_documents where application_id = app and active and document_type = 'bank_statement'
      and statement_month = '2026-10-01' and additional_statement_months = array['2026-09-01', '2026-08-01']::date[]) then
    raise exception 'the uploaded object should have one document row with all three months';
  end if;
end $$;
reset role;
