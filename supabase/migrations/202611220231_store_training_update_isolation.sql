-- A training record may be edited only by its owner and must remain in the active store.
drop policy if exists store_training_update on public.store_training;
create policy store_training_update on public.store_training for update to authenticated
  using (store_id = (select private.current_store_id()) and user_id = (select auth.uid()))
  with check (store_id = (select private.current_store_id()) and user_id = (select auth.uid()));
