CREATE OR REPLACE FUNCTION private.notify_store(p_store_id uuid, p_event text, p_href text, p_application_id uuid, p_details jsonb) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  select u.user_id, p_store_id, p_application_id, p_event, p_href, coalesce(p_details, '{}'::jsonb)
  from (
    select m.user_id from public.user_memberships m where m.store_id = p_store_id and m.active and m.role in ('store_admin', 'store_staff')
    union
    select l.user_id from public.store_branch_access l
    join public.user_memberships m on m.user_id = l.user_id and m.active and m.role in ('store_admin', 'store_staff')
    where l.store_id = p_store_id
  ) u
$$;
