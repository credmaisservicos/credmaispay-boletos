-- Storage keys include a filename extension; pass only the sale UUID to visibility checks.
drop policy if exists counter_signatures_insert on storage.objects;
create policy counter_signatures_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'counter-signatures'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$'
    and (select private.unit_can(split_part(name, '/', 1), 'vender'))
    and (select private.unit_sale_signature_visible(
      split_part(name, '/', 1), regexp_replace(split_part(name, '/', 2), '\.png$', '')
    ))
  );

drop policy if exists counter_signatures_read on storage.objects;
create policy counter_signatures_read on storage.objects for select to authenticated
  using (
    bucket_id = 'counter-signatures'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$'
    and (
      (select private.is_operator())
      or (
        (select private.unit_can(split_part(name, '/', 1), 'vender'))
        and (select private.unit_sale_signature_visible(
          split_part(name, '/', 1), regexp_replace(split_part(name, '/', 2), '\.png$', '')
        ))
      )
    )
  );
