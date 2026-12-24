CREATE OR REPLACE FUNCTION public.edit_customer_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamp with time zone, p_visible_until timestamp with time zone, p_tone text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.customer_announcements;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  select * into v_row from public.customer_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  perform public.update_customer_announcement(p_id, p_title, p_body, p_visible_from, p_visible_until);
  update public.customer_announcements set tone = p_tone where id = p_id;
  insert into public.admin_management_history(entity, entity_id, operation, before_data, actor_id) values('customer_announcement', p_id::text, 'updated', to_jsonb(v_row), (select auth.uid()));
end; $$;
