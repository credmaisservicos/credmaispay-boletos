CREATE OR REPLACE FUNCTION public.register_upload_session_file(p_session_id uuid, p_slot text, p_object_path text, p_mime text, p_size bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_session public.upload_sessions; v_pre uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_session from public.upload_sessions where id = p_session_id and expires_at > now();
  if not found then raise exception 'session expired' using errcode = '22023'; end if;
  if left(p_object_path, length(v_session.store_id::text || '/sessions/' || v_session.id::text || '/')) <> v_session.store_id::text || '/sessions/' || v_session.id::text || '/' then
    raise exception 'invalid path' using errcode = '42501';
  end if;
  if (select count(*) from public.upload_session_files where session_id = p_session_id) >= 20 then raise exception 'too many files' using errcode = '54000'; end if;
  insert into public.upload_session_files (session_id, store_id, slot, object_path, mime_type, file_size_bytes)
    values (p_session_id, v_session.store_id, p_slot, p_object_path, p_mime, p_size);
  if v_session.created_by is not null then
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
      values (v_session.created_by, v_session.store_id, 'upload.received', null, jsonb_build_object('slot', p_slot, 'session_id', p_session_id));
  end if;
  select id into v_pre from public.pre_applications where upload_session_id = p_session_id;
  if v_pre is not null then perform public.convert_pre_application(v_pre); end if;
end; $$;
