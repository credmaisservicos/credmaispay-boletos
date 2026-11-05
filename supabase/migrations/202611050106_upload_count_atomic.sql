-- Serialize concurrent registrations by locking their parent rows before enforcing file-count caps.
create index if not exists customer_request_attachments_request_idx
  on public.customer_request_attachments (request_id);

create or replace function public.register_customer_attachment(p_token text, p_request_id uuid, p_object_path text, p_mime text, p_size bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_request_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf is null then return 'invalid_session'; end if;
  select id into v_request_id from public.customer_requests where id = p_request_id and cpf = v_cpf for update;
  if not found then return 'not_found'; end if;
  if left(p_object_path, 12) <> v_cpf || '/' then return 'invalid'; end if;
  if (select count(*) from public.customer_request_attachments where request_id = p_request_id) >= 5 then return 'too_many'; end if;
  insert into public.customer_request_attachments (request_id, cpf, object_path, mime_type, file_size_bytes)
  values (p_request_id, v_cpf, p_object_path, p_mime, p_size);
  return 'ok';
end; $$;
revoke all on function public.register_customer_attachment(text, uuid, text, text, bigint) from public, anon, authenticated;
grant execute on function public.register_customer_attachment(text, uuid, text, text, bigint) to service_role;

create or replace function public.register_upload_session_file(p_session_id uuid, p_slot text, p_object_path text, p_mime text, p_size bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_session public.upload_sessions;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_session from public.upload_sessions where id = p_session_id and expires_at > now() for update;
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
end; $$;
revoke all on function public.register_upload_session_file(uuid, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.register_upload_session_file(uuid, text, text, text, bigint) to service_role;
