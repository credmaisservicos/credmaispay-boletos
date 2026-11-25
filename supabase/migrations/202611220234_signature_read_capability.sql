-- Signature evidence is sensitive customer data and follows the store's sales capability.
drop policy if exists sale_signatures_read on public.sale_signatures;
create policy sale_signatures_read on public.sale_signatures for select to authenticated
  using (
    (select private.is_operator())
    or (
      (select private.store_can('vender'))
      and (select private.can_see_sale(sale_id))
    )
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
        and (select private.unit_sale_signature_visible(split_part(name, '/', 1), split_part(name, '/', 2)))
      )
    )
  );
