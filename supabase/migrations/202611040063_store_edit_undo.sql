-- Store panel: edit, delete and undo for notes, board posts, goals, online forms and cancellation requests.

-- 1. Customer notes: the old "for all" policy required created_by = auth.uid() on every write, so marking
-- a colleague's reminder done failed silently, while any staff member could delete any note.
drop policy if exists store_customer_notes_all on public.store_customer_notes;
create policy store_customer_notes_read on public.store_customer_notes for select to authenticated
  using (store_id = (select private.current_store_id()));
create policy store_customer_notes_insert on public.store_customer_notes for insert to authenticated
  with check (store_id = (select private.current_store_id()) and created_by = (select auth.uid()));
create policy store_customer_notes_update on public.store_customer_notes for update to authenticated
  using (store_id = (select private.current_store_id()) and (created_by = (select auth.uid()) or (select private.is_store_admin())))
  with check (store_id = (select private.current_store_id()));
create policy store_customer_notes_delete on public.store_customer_notes for delete to authenticated
  using (store_id = (select private.current_store_id()) and (created_by = (select auth.uid()) or (select private.is_store_admin())));

-- 4. Online forms: a discarded form can go back to 'new' (restore). All other rules are unchanged.
create or replace function public.set_pre_application_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if p_status not in ('new', 'opened', 'converted', 'discarded') then raise exception 'invalid status' using errcode = '22023'; end if;
  if p_status = 'new' then
    update public.pre_applications
    set status = 'new', handled_by = (select auth.uid()), handled_at = now()
    where id = p_id and store_id = v_store and status = 'discarded';
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    return;
  end if;
  update public.pre_applications
  set status = case when p_status = 'opened' and status <> 'new' then status else p_status end,
      handled_by = (select auth.uid()), handled_at = now()
  where id = p_id and store_id = v_store;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
end; $$;
revoke all on function public.set_pre_application_status(uuid, text) from public, anon;
grant execute on function public.set_pre_application_status(uuid, text) to authenticated;

-- 5. Cancellation requests: the store can withdraw its own pending request.
alter table public.sale_cancellation_requests drop constraint if exists sale_cancellation_requests_status_check;
alter table public.sale_cancellation_requests add constraint sale_cancellation_requests_status_check
  check (status in ('pending', 'approved', 'rejected', 'withdrawn'));

create or replace function public.withdraw_sale_cancellation_request(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_request public.sale_cancellation_requests;
  v_application uuid;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_request from public.sale_cancellation_requests where id = p_id and store_id = v_store for update;
  if not found or v_request.status <> 'pending' then raise exception 'request not pending' using errcode = '22023'; end if;
  if v_request.requested_by <> (select auth.uid()) and not (select private.is_store_admin()) then
    raise exception 'request not available' using errcode = '42501';
  end if;
  update public.sale_cancellation_requests
  set status = 'withdrawn', decided_by = (select auth.uid()), decided_at = now()
  where id = p_id;
  select application_id into v_application from public.sales where id = v_request.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_application, (select auth.uid()), 'sale.cancellation_withdrawn', jsonb_build_object('sale_id', v_request.sale_id, 'request_id', p_id, 'kind', v_request.kind));
end; $$;
revoke all on function public.withdraw_sale_cancellation_request(uuid) from public, anon;
grant execute on function public.withdraw_sale_cancellation_request(uuid) to authenticated;
