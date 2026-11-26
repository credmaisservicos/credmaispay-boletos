alter table public.application_documents
  add column additional_statement_months date[] not null default '{}',
  add constraint grouped_statement_pdf check (
    cardinality(additional_statement_months) between 0 and 2
    and array_position(additional_statement_months, null) is null
    and (cardinality(additional_statement_months) = 0
      or (document_type = 'bank_statement' and mime_type = 'application/pdf'))
  );

create or replace function private.submit_application_impl(p_application_id uuid, p_documents jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_application public.applications;
  v_document record;
  v_prefix text;
  v_count integer;
  v_statement_months integer;
  v_valid_statement_months integer;
begin
  if (select private.current_store_id()) is null then
    raise exception 'store access required' using errcode = '42501';
  end if;

  select * into v_application from public.applications
  where id = p_application_id and store_id = (select private.current_store_id())
  for update;

  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status = 'submitted' then return; end if;
  if v_application.status not in ('draft', 'needs_information') then
    raise exception 'application cannot be submitted from current status' using errcode = '22023';
  end if;
  if jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'invalid document list' using errcode = '22023';
  end if;

  v_count := jsonb_array_length(p_documents);
  if (v_application.status = 'draft' and v_count not between 4 and 7)
    or v_count > 7
    or (select count(distinct x.object_path) from jsonb_to_recordset(p_documents) as x(object_path text)) <> v_count then
    raise exception 'invalid document list' using errcode = '22023';
  end if;

  v_prefix := v_application.store_id::text || '/' || v_application.id::text || '/';
  update public.application_documents d
  set active = false
  where d.application_id = v_application.id and d.active
    and (case when d.document_type in ('payslip', 'other_income') then 'income' else d.document_type end) in (
      select case when x.document_type in ('payslip', 'other_income') then 'income' else x.document_type end
      from jsonb_to_recordset(p_documents) as x(document_type text)
    );

  for v_document in
    select * from jsonb_to_recordset(p_documents) as d(
      document_type text, file_name text, mime_type text, file_size_bytes bigint,
      object_path text, statement_month date, additional_statement_months date[]
    )
  loop
    if v_document.document_type is null or v_document.document_type not in ('identity','address','bank_statement','payslip','other_income') then
      raise exception 'invalid document type' using errcode = '22023';
    end if;
    if left(v_document.object_path, length(v_prefix)) <> v_prefix then
      raise exception 'document path is outside the application' using errcode = '42501';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'application-documents' and o.name = v_document.object_path) then
      raise exception 'uploaded document was not found' using errcode = '23503';
    end if;
    insert into public.application_documents (
      store_id, application_id, document_type, file_name, mime_type,
      file_size_bytes, object_path, statement_month, additional_statement_months, uploaded_by, active
    ) values (
      v_application.store_id, v_application.id, v_document.document_type,
      left(regexp_replace(v_document.file_name, '[^[:alnum:] ._()-]', '', 'g'), 120),
      v_document.mime_type, v_document.file_size_bytes, v_document.object_path,
      v_document.statement_month, coalesce(v_document.additional_statement_months, '{}'), (select auth.uid()), true
    );
  end loop;

  select count(*), count(distinct m.month) filter (where extract(day from m.month) = 1)
  into v_statement_months, v_valid_statement_months
  from public.application_documents d
  cross join lateral unnest(array_prepend(d.statement_month, d.additional_statement_months)) as m(month)
  where d.application_id = p_application_id and d.document_type = 'bank_statement' and d.active;

  if (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'identity' and d.active) <> 1
    or (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'address' and d.active) <> 1
    or v_statement_months <> 3 or v_valid_statement_months <> 3
    or (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type in ('payslip', 'other_income') and d.active) < 1 then
    raise exception 'required documents are missing' using errcode = '23514';
  end if;

  update public.applications set status = 'submitted', submitted_at = now(), updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.submitted',
    jsonb_build_object('document_count', v_count, 'resubmission', v_application.status = 'needs_information'));
  insert into public.user_notifications (user_id, store_id, application_id, event_type)
  select m.user_id, v_application.store_id, p_application_id, 'application.submitted'
  from public.user_memberships m where m.role = 'operator' and m.active;
end;
$$;

drop function public.statement_extraction_queue(integer);
create function public.statement_extraction_queue(p_limit integer default 40)
returns table (id uuid, application_id uuid, store_id uuid, document_type text, file_name text, mime_type text,
  file_size_bytes bigint, object_path text, statement_month date, additional_statement_months date[])
language sql stable security definer set search_path = '' as $$
  select d.id, d.application_id, d.store_id, d.document_type, d.file_name, d.mime_type, d.file_size_bytes,
    d.object_path, d.statement_month, d.additional_statement_months
  from public.application_documents d
  join public.applications a on a.id = d.application_id
  left join public.application_statement_runs r on r.document_id = d.id
  where d.active and d.document_type = 'bank_statement'
    and a.status in ('submitted', 'in_review')
    and (r.document_id is null or (r.status = 'failed' and r.attempts < 3) or (r.status = 'processing' and r.attempts < 3 and r.started_at < now() - interval '10 minutes'))
  order by a.submitted_at nulls last, d.created_at, d.id
  limit least(greatest(coalesce(p_limit, 40), 1), 200);
$$;
revoke all on function public.statement_extraction_queue(integer) from public, anon, authenticated;
grant execute on function public.statement_extraction_queue(integer) to service_role;

notify pgrst, 'reload schema';
