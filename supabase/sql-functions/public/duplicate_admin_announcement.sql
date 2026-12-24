CREATE OR REPLACE FUNCTION public.duplicate_admin_announcement(p_id uuid, p_customer boolean, p_visible_from timestamp with time zone) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_customer public.customer_announcements; v_store public.store_announcements; v_id uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_visible_from is null or p_visible_from <= now() then raise exception 'future schedule required' using errcode = '22023'; end if;
  if p_customer then
    select * into v_customer from public.customer_announcements where id = p_id;
    if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
    insert into public.customer_announcements(title, body, tone, visible_from, created_by) values(v_customer.title, v_customer.body, v_customer.tone, p_visible_from, (select auth.uid())) returning id into v_id;
  else
    select * into v_store from public.store_announcements where id = p_id;
    if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
    v_id := public.create_scheduled_announcement(v_store.title, v_store.body, v_store.audience, v_store.segment, v_store.store_id, p_visible_from);
  end if;
  insert into public.admin_management_history(entity, entity_id, operation, after_data, actor_id) values(case when p_customer then 'customer_announcement' else 'announcement' end, p_id::text, 'duplicated', jsonb_build_object('new_id', v_id), (select auth.uid()));
  return v_id;
end; $$;
