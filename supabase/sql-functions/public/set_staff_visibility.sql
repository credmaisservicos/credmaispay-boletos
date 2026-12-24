CREATE OR REPLACE FUNCTION public.set_staff_visibility(p_own_only boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  perform private.assert_primary_unit_admin();
  update public.stores set staff_sees_own_only = coalesce(p_own_only, false) where id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.staff_visibility', jsonb_build_object('own_only', coalesce(p_own_only, false)));
end; $$;
