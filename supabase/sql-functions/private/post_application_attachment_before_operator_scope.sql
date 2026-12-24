CREATE OR REPLACE FUNCTION private.post_application_attachment_before_operator_scope(p_application_id uuid, p_object_path text, p_mime text, p_size bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_app public.applications;
  v_side text;
  v_body constant text := 'Arquivo anexado.';
  v_message uuid;
  v_id uuid;
begin
  select * into v_app from public.applications where id = p_application_id;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if (select private.is_operator()) then
    v_side := 'operator';
  elsif v_app.store_id = (select private.current_store_id())
    and (select private.store_can('propostas_complementar'))
    and (select private.can_see_application(v_app.id)) then
    v_side := 'store';
  else
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_object_path is null or left(p_object_path, 74) <> v_app.store_id::text || '/' || v_app.id::text || '/' then
    raise exception 'invalid path' using errcode = '22023';
  end if;
  if (select count(*) from public.application_messages where author_id = (select auth.uid()) and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many messages' using errcode = '54000';
  end if;
  if (select count(*) from public.application_message_attachments where application_id = v_app.id) >= 50 then
    raise exception 'too many attachments' using errcode = '22023';
  end if;
  insert into public.application_messages (application_id, store_id, author_id, author_side, body)
  values (v_app.id, v_app.store_id, (select auth.uid()), v_side, v_body) returning id into v_message;
  insert into public.application_message_attachments (message_id, application_id, store_id, object_path, mime_type, file_size_bytes, uploaded_by)
  values (v_message, v_app.id, v_app.store_id, p_object_path, p_mime, p_size, (select auth.uid())) returning id into v_id;
  if v_side = 'operator' then
    perform private.notify_store(v_app.store_id, 'application.message', '/loja/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  else
    perform private.notify_operators(v_app.store_id, 'application.message', '/operador/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  end if;
  return v_id;
end; $$;
