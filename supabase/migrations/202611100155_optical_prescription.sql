-- Optical stores: a purchase of prescription glasses may carry the prescription (PDF or image) as an optional
-- document of the credit request (docs/superpowers/plans/2026-11-10-antecipacao.md, lot 4). It never counts
-- toward the required documents; submit_application accepts one more file in the list for it.
alter table public.application_documents drop constraint application_documents_document_type_check;
alter table public.application_documents add constraint application_documents_document_type_check
  check (document_type in ('identity', 'address', 'bank_statement', 'payslip', 'other_income', 'prescription'));

-- Same function as before; only the accepted list sizes grow by one (the optional prescription).
CREATE OR REPLACE FUNCTION public.submit_application(p_application_id uuid, p_documents jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_application public.applications;
  v_document record;
  v_prefix text;
  v_count integer;
begin
  if (select private.current_store_id()) is null then
    raise exception 'store access required' using errcode = '42501';
  end if;

  select * into v_application from public.applications
  where id = p_application_id and store_id = (select private.current_store_id())
  for update;

  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status = 'submitted' then
    return;
  end if;
  if v_application.status not in ('draft', 'needs_information') then
    raise exception 'application cannot be submitted from current status' using errcode = '22023';
  end if;

  if jsonb_typeof(p_documents) <> 'array' then
    raise exception 'invalid document list' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_documents);
  -- A first submission sends the full set; a resubmission may send only the replaced groups.
  if (v_application.status = 'draft' and v_count not between 6 and 8)
    or (v_application.status = 'needs_information' and v_count > 8) then
    raise exception 'invalid document list' using errcode = '22023';
  end if;

  v_prefix := v_application.store_id::text || '/' || v_application.id::text || '/';

  -- Replace whole groups present in the new list.
  update public.application_documents d
  set active = false
  where d.application_id = v_application.id
    and d.active
    and (case when d.document_type in ('payslip', 'other_income') then 'income' else d.document_type end) in (
      select case when x.document_type in ('payslip', 'other_income') then 'income' else x.document_type end
      from jsonb_to_recordset(p_documents) as x(document_type text)
    );

  for v_document in
    select * from jsonb_to_recordset(p_documents) as d(
      document_type text, file_name text, mime_type text, file_size_bytes bigint,
      object_path text, statement_month date
    )
  loop
    if v_document.object_path is null or left(v_document.object_path, length(v_prefix)) <> v_prefix then
      raise exception 'document path is outside the application' using errcode = '42501';
    end if;
    if not exists (
      select 1 from storage.objects as o
      where o.bucket_id = 'application-documents' and o.name = v_document.object_path
    ) then
      raise exception 'uploaded document was not found' using errcode = '23503';
    end if;
    insert into public.application_documents (
      store_id, application_id, document_type, file_name, mime_type,
      file_size_bytes, object_path, statement_month, uploaded_by, active
    ) values (
      v_application.store_id, v_application.id, v_document.document_type,
      left(regexp_replace(v_document.file_name, '[^[:alnum:] ._()-]', '', 'g'), 120),
      v_document.mime_type, v_document.file_size_bytes, v_document.object_path,
      v_document.statement_month, (select auth.uid()), true
    );
  end loop;

  if (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'identity' and d.active) <> 1
    or (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'address' and d.active) <> 1
    or (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'bank_statement' and d.active) <> 3
    or (select count(distinct d.statement_month) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'bank_statement' and d.active) <> 3
    or (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type in ('payslip', 'other_income') and d.active) < 1 then
    raise exception 'required documents are missing' using errcode = '23514';
  end if;

  update public.applications set status = 'submitted', submitted_at = now(), updated_at = now()
  where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.submitted',
    jsonb_build_object('document_count', v_count, 'resubmission', v_application.status = 'needs_information'));
  insert into public.user_notifications (user_id, store_id, application_id, event_type)
  select m.user_id, v_application.store_id, p_application_id, 'application.submitted'
  from public.user_memberships as m
  where m.role = 'operator' and m.active;
end;
$function$

;
