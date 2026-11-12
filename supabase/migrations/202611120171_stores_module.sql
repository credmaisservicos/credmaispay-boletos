-- Stores module: suspending or reactivating a store records the reason in the store history.
-- The app falls back to set_store_active(uuid, boolean) while this migration is not applied.
create or replace function public.set_store_active_reason(p_store_id uuid, p_active boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if v_reason is not null and char_length(v_reason) > 300 then
    raise exception 'reason too long' using errcode = '22023';
  end if;
  if not p_active and (v_reason is null or char_length(v_reason) < 5) then
    raise exception 'reason required to suspend a store' using errcode = '22023';
  end if;
  update public.stores set active = p_active where id = p_store_id;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.status_changed', jsonb_build_object('active', p_active, 'reason', v_reason));
end;
$$;

revoke all on function public.set_store_active_reason(uuid, boolean, text) from public, anon;
grant execute on function public.set_store_active_reason(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
