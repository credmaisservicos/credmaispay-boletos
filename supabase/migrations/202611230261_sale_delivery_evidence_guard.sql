-- Delivery data can affect whether a sale may be cancelled. Restrict writes to
-- members with selling permission and keep the evidence tied to its original sale.

drop policy if exists sale_deliveries_write on public.sale_deliveries;
create policy sale_deliveries_write on public.sale_deliveries for insert to authenticated
  with check (
    store_id = (select private.current_store_id())
    and updated_by = (select auth.uid())
    and (select private.store_can('vender'))
    and exists (
      select 1 from public.sales s
      where s.id = sale_id and s.store_id = (select private.current_store_id())
    )
  );

drop policy if exists sale_deliveries_update on public.sale_deliveries;
create policy sale_deliveries_update on public.sale_deliveries for update to authenticated
  using (store_id = (select private.current_store_id()) and (select private.store_can('vender')))
  with check (
    store_id = (select private.current_store_id())
    and updated_by = (select auth.uid())
    and (select private.store_can('vender'))
    and exists (
      select 1 from public.sales s
      where s.id = sale_id and s.store_id = (select private.current_store_id())
    )
  );

create or replace function private.guard_sale_delivery_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.sale_id is distinct from old.sale_id or new.store_id is distinct from old.store_id then
    raise exception 'delivery identity is immutable' using errcode = '22023';
  end if;
  if old.delivered_on is not null and new.delivered_on is null then
    raise exception 'delivery evidence cannot be cleared' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger sale_deliveries_guard_update
  before update on public.sale_deliveries
  for each row execute function private.guard_sale_delivery_update();
