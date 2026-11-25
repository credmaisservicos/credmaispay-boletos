-- Signature evidence follows the same sale visibility as the rest of the store panel.
drop policy if exists sale_signatures_read on public.sale_signatures;
create policy sale_signatures_read on public.sale_signatures for select to authenticated
  using ((select private.can_see_sale(sale_id)));

drop policy if exists sale_signatures_insert on public.sale_signatures;
create policy sale_signatures_insert on public.sale_signatures for insert to authenticated
  with check (
    store_id = (select private.current_store_id())
    and created_by = (select auth.uid())
    and (select private.store_can('vender'))
    and object_path = store_id::text || '/' || sale_id::text || '.png'
    and exists (
      select 1 from public.sales s
      where s.id = sale_signatures.sale_id
        and s.store_id = sale_signatures.store_id
        and s.store_id = (select private.current_store_id())
        and s.status <> 'cancelled'
        and (select private.can_see_sale(s.id))
    )
    and exists (
      select 1 from storage.objects o
      where o.bucket_id = 'counter-signatures' and o.name = sale_signatures.object_path
    )
  );

drop policy if exists counter_signatures_insert on storage.objects;
create policy counter_signatures_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'counter-signatures'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$'
    and (select private.store_can('vender'))
    and exists (
      select 1 from public.sales s
      where s.id = case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$' then split_part(name, '/', 2)::uuid end
        and s.store_id::text = split_part(name, '/', 1)
        and s.store_id = (select private.current_store_id())
        and s.status <> 'cancelled'
        and (select private.can_see_sale(s.id))
    )
  );

drop policy if exists counter_signatures_read on storage.objects;
create policy counter_signatures_read on storage.objects for select to authenticated
  using (
    bucket_id = 'counter-signatures'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$'
    and exists (
      select 1 from public.sales s
      where s.id = case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$' then split_part(name, '/', 2)::uuid end
        and s.store_id::text = split_part(name, '/', 1)
        and (select private.can_see_sale(s.id))
    )
  );

-- Customer files remain private and are opened only by audited server routes.
drop policy if exists customer_attachments_operator_read on storage.objects;
update storage.buckets set public = false where id = 'customer-attachments';
