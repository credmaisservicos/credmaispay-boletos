CREATE OR REPLACE FUNCTION public.remove_application_assignment(p_application_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if v_store is null then raise exception 'application not found' using errcode = '22023'; end if;
  delete from public.application_assignments where application_id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'application.assignment_removed', '{}'::jsonb);
end;
$$;
