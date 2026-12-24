CREATE OR REPLACE FUNCTION private.notify_operator_admins(p_store_id uuid, p_application_id uuid, p_actor uuid, p_event text, p_href text, p_details jsonb) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  select m.user_id, p_store_id, p_application_id, p_event, p_href, coalesce(p_details, '{}'::jsonb)
  from public.user_memberships m
  where m.role = 'operator' and m.active and m.operator_role = 'admin' and m.user_id is distinct from p_actor
$$;
