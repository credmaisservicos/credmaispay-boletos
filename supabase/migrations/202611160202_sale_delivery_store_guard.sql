drop policy sale_deliveries_update on public.sale_deliveries;
create policy sale_deliveries_update on public.sale_deliveries for update to authenticated
  using (
    store_id = (select private.current_store_id())
    and exists (select 1 from public.sales s where s.id = sale_deliveries.sale_id and s.store_id = (select private.current_store_id()))
  )
  with check (
    store_id = (select private.current_store_id())
    and updated_by = (select auth.uid())
    and exists (select 1 from public.sales s where s.id = sale_deliveries.sale_id and s.store_id = (select private.current_store_id()))
  );
