-- Operators read customer attachments (signed URLs created with the operator session).
create policy customer_attachments_operator_read on storage.objects for select to authenticated
  using (bucket_id = 'customer-attachments' and (select private.is_operator()));
