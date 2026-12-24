CREATE OR REPLACE FUNCTION public.set_store_active_reason(p_store_id uuid, p_active boolean, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
