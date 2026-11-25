-- Upgrade-only validation: abort without changing legacy notes if cross-unit links need reconciliation.
alter table public.store_customer_notes
  validate constraint store_customer_notes_customer_same_store;
