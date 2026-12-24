CREATE OR REPLACE FUNCTION public.save_message_template(p_key text, p_subject text, p_body text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_key not in ('email_reminder', 'email_overdue', 'whatsapp_reminder', 'whatsapp_overdue', 'email_overdue_2', 'whatsapp_overdue_2',
    'email_overdue_3', 'whatsapp_overdue_3', 'email_paid', 'whatsapp_paid', 'email_welcome', 'whatsapp_welcome') then
    raise exception 'invalid key' using errcode = '22023';
  end if;
  if p_body is null then
    delete from public.message_templates where key = p_key;
  else
    if length(trim(p_body)) not between 20 and 4000 then raise exception 'invalid body' using errcode = '22023'; end if;
    if p_key like 'email_%' and (p_subject is null or length(trim(p_subject)) not between 3 and 200) then raise exception 'subject required' using errcode = '22023'; end if;
    insert into public.message_templates (key, subject, body, updated_by)
    values (p_key, case when p_key like 'email_%' then trim(p_subject) end, trim(p_body), (select auth.uid()))
    on conflict (key) do update set subject = excluded.subject, body = excluded.body, updated_by = excluded.updated_by, updated_at = now();
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'message.template_saved', jsonb_build_object('key', p_key, 'reset', p_body is null));
end; $$;
