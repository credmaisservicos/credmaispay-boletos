CREATE OR REPLACE FUNCTION private.audit_unit_access() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.store_branch_access := case when tg_op = 'DELETE' then old else new end;
begin
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), 'store.unit_access_' || lower(tg_op),
    jsonb_build_object('target_user_id', v_row.user_id, 'role', v_row.role, 'staff_profile', v_row.staff_profile));
  return null;
end; $$;
