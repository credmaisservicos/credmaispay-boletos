-- Evaluate session-level checks once per statement while keeping the active-unit condition.
alter policy stores_read on public.stores
  using ((select private.is_operator()) or id = (select private.current_store_id()));
