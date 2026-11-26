create or replace function public.register_customer_attachment_version(p_token text,p_request_id uuid,p_previous_id uuid,p_object_path text,p_mime text,p_size bigint)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_cpf text:=private.customer_session_cpf(p_token);
  -- No upload metadata means the server is checking permission before opening a Storage write.
  v_check_only boolean:=p_object_path is null and p_mime is null and p_size is null;
  v_new uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if v_cpf is null then return 'invalid_session'; end if;
  perform id from public.customer_requests where id=p_request_id and cpf=v_cpf and status<>'cancelled' for update;
  if not found then return 'not_found'; end if;
  if not v_check_only and (coalesce(p_object_path,'') !~ ('^requests/'||p_request_id::text||'/[0-9a-f-]{36}[.](png|jpg|pdf)$') or p_mime is null or p_mime not in('image/png','image/jpeg','application/pdf') or p_size is null or p_size not between 1 and 10485760) then return 'invalid'; end if;
  if p_previous_id is not null then
    perform id from public.customer_request_attachments where id=p_previous_id and request_id=p_request_id and cpf=v_cpf and superseded_by is null and not uploaded_by_operator for update;
    if not found then return 'invalid_previous'; end if;
  elsif (select count(*) from public.customer_request_attachments where request_id=p_request_id and superseded_by is null and not uploaded_by_operator)>=5 then return 'too_many'; end if;
  if (select count(*) from public.customer_request_attachments where request_id=p_request_id and not uploaded_by_operator)>=20 then return 'too_many'; end if;
  if v_check_only then return 'ready'; end if;
  insert into public.customer_request_attachments(request_id,cpf,object_path,mime_type,file_size_bytes) values(p_request_id,v_cpf,p_object_path,p_mime,p_size) returning id into v_new;
  if p_previous_id is not null then update public.customer_request_attachments set superseded_by=v_new where id=p_previous_id; end if;
  insert into public.audit_events(event_type,details) values('customer_attachment.registered',jsonb_build_object('attachment_id',v_new,'request_id',p_request_id,'supersedes',p_previous_id));
  return 'ok';
end $$;

revoke all on function public.register_customer_attachment_version(text,uuid,uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.register_customer_attachment_version(text,uuid,uuid,text,text,bigint) to service_role;
