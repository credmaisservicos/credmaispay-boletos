CREATE OR REPLACE FUNCTION public.register_operator_request_attachment(p_request_id uuid, p_object_path text, p_mime text, p_size bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_cpf text; v_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select cpf into v_cpf from public.customer_requests where id = p_request_id and status not in ('closed', 'cancelled') for update;
  if v_cpf is null then raise exception 'request not found or closed' using errcode = 'P0002'; end if;
  if coalesce(p_object_path, '') !~ ('^requests/' || p_request_id::text || '/[0-9a-f-]{36}[.](png|jpg|pdf)$') then
    raise exception 'invalid path' using errcode = '22023';
  end if;
  if (select count(*) from public.customer_request_attachments where request_id = p_request_id and uploaded_by_operator) >= 10 then
    raise exception 'too many attachments' using errcode = '22023';
  end if;
  insert into public.customer_request_attachments (request_id, cpf, object_path, mime_type, file_size_bytes, uploaded_by_operator, uploaded_by)
  values (p_request_id, v_cpf, p_object_path, p_mime, p_size, true, (select auth.uid()))
  returning id into v_id;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'operator_attachment.registered', jsonb_build_object('attachment_id', v_id, 'request_id', p_request_id));
  return v_id;
end$_$;
