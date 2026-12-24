CREATE OR REPLACE FUNCTION public.transfer_application(p_application_id uuid, p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id()); v_app public.applications;
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id and store_id = v_store for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from private.unit_people(v_store, array['store_admin', 'store_staff']) p where p.user_id = p_user_id) then
    raise exception 'invalid user' using errcode = '22023';
  end if;
  update public.applications set created_by = p_user_id, updated_at = now() where id = v_app.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_app.id, (select auth.uid()), 'application.transferred', jsonb_build_object('from', v_app.created_by, 'to', p_user_id));
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  values (p_user_id, v_store, v_app.id, 'application.transferred', '/loja/solicitacoes/' || v_app.id, jsonb_build_object('protocol', v_app.protocol));
end; $$;
