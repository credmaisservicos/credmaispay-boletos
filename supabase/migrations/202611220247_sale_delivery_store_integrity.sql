-- RLS protects authenticated store users; this constraint also preserves the
-- sale/store relationship for every write path, including privileged callers.
alter table public.sale_deliveries
  add constraint sale_deliveries_sale_store_fkey
  foreign key (sale_id, store_id)
  references public.sales (id, store_id)
  not valid;

alter table public.sale_deliveries
  validate constraint sale_deliveries_sale_store_fkey;
