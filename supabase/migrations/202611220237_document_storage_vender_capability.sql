drop policy application_documents_storage_read on storage.objects;
create policy application_documents_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'application-documents'
    and (select private.unit_can(split_part(name, '/', 1), 'vender'))
    and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
    and not (select private.application_document_registered(name))
  );

drop policy application_documents_storage_insert on storage.objects;
create policy application_documents_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'application-documents'
    and (select private.unit_can(split_part(name, '/', 1), 'vender'))
    and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
  );

drop policy application_documents_storage_delete on storage.objects;
create policy application_documents_storage_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'application-documents'
    and (select private.unit_can(split_part(name, '/', 1), 'vender'))
    and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
    and not (select private.application_document_registered(name))
  );
