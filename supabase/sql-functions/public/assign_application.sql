CREATE OR REPLACE FUNCTION public.assign_application(p_application_id uuid, p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if v_store is null then raise exception 'application not found' using errcode = '22023'; end if;
  if p_user_id is null then
    delete from public.application_assignments where application_id = p_application_id;
  else
    if not exists (select 1 from public.user_memberships where user_id = p_user_id and role = 'operator' and active and coalesce(operator_role, 'admin') in ('admin', 'analyst')) then
      raise exception 'assignee must be an active credit operator' using errcode = '22023';
    end if;
    insert into public.application_assignments (application_id, store_id, user_id, assigned_by) values (p_application_id, v_store, p_user_id, (select auth.uid()))
    on conflict (application_id) do update set user_id = excluded.user_id, assigned_by = excluded.assigned_by, assigned_at = now();
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'application.assigned', jsonb_build_object('user_id', p_user_id));
end; $$;
