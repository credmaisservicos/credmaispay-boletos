-- Customer notes are store-scoped activity records. Keep their customer and authorship immutable,
-- and prevent a note in one tenant from referencing another tenant's customer.
alter table public.store_customer_notes add constraint store_customer_notes_customer_same_store
  foreign key (customer_id,store_id) references public.customers(id,store_id) not valid;

revoke insert,update on public.store_customer_notes from authenticated;
grant insert (store_id,customer_id,kind,body,remind_on,created_by) on public.store_customer_notes to authenticated;
grant update (kind,body,remind_on,done) on public.store_customer_notes to authenticated;

drop policy if exists store_customer_notes_insert on public.store_customer_notes;
create policy store_customer_notes_insert on public.store_customer_notes for insert to authenticated
  with check (store_id=(select private.current_store_id()) and created_by=(select auth.uid())
    and exists(select 1 from public.customers c where c.id=store_customer_notes.customer_id and c.store_id=store_customer_notes.store_id));

drop policy if exists store_customer_notes_update on public.store_customer_notes;
create policy store_customer_notes_update on public.store_customer_notes for update to authenticated
  using (store_id=(select private.current_store_id()) and (created_by=(select auth.uid()) or (select private.is_store_admin())))
  with check (store_id=(select private.current_store_id())
    and exists(select 1 from public.customers c where c.id=store_customer_notes.customer_id and c.store_id=store_customer_notes.store_id));
