-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: public.convert_pre_application
CREATE OR REPLACE FUNCTION public.convert_pre_application(p_pre_application_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_pre public.pre_applications;
  v_customer public.customers;
  v_application uuid;
  v_product public.store_products;
  v_amount bigint;
  v_entry bigint;
  v_count integer;
  v_frequency text;
  v_rate integer;
  v_total bigint;
  v_installment bigint;
  v_first_due date := (now() at time zone 'America/Sao_Paulo')::date + 30;
  v_file record;
  v_type text;
begin
  select * into v_pre from public.pre_applications where id = p_pre_application_id for update;
  if not found then return null; end if;
  if v_pre.application_id is not null then return v_pre.application_id; end if;
  -- Without terms this stays a pre-application: the store can complete it with the same request key.
  if v_pre.upload_session_id is null or v_pre.status not in ('new','opened') or v_pre.amount_cents is null then
    return null;
  end if;
  -- A draft created by the store owns completion. Never append to it or mark it submitted here.
  if exists (select 1 from public.applications a where a.store_id=v_pre.store_id and a.request_key=v_pre.id) then
    return null;
  end if;

  if exists (
    select 1 from unnest(array['identity','address','bank_statement_1','bank_statement_2','bank_statement_3',
      case when v_pre.buyer_company is null then 'payslip' else 'other_income' end]) as required(slot)
    where not exists (select 1 from public.upload_session_files f
      where f.session_id=v_pre.upload_session_id and f.store_id=v_pre.store_id and f.slot=required.slot)
  ) then return null; end if;

  select c.* into v_customer from public.customers c where c.store_id = v_pre.store_id and c.cpf = v_pre.cpf;
  if not found then
    insert into public.customers (store_id, full_name, cpf, birth_date, phone, email, postal_code, address_line,
      address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, created_by)
    values (v_pre.store_id, v_pre.full_name, v_pre.cpf, v_pre.birth_date, v_pre.phone, coalesce(v_pre.email, ''),
      v_pre.postal_code, v_pre.address_line, v_pre.address_number, v_pre.address_complement, v_pre.neighborhood,
      v_pre.city, v_pre.state, v_pre.occupation, v_pre.monthly_income_cents, null)
    returning * into v_customer;
  end if;

  v_amount := v_pre.amount_cents;
  select p.* into v_product from public.store_products p
  where p.store_id = v_pre.store_id and p.active and lower(trim(p.name)) = lower(trim(coalesce(v_pre.product, '')))
  order by p.updated_at desc, p.id limit 1;
  if v_product.id is not null then
    v_count := v_product.installment_count;
    v_frequency := v_product.payment_frequency;
    v_entry := v_product.entry_cents;
  else
    v_count := least(6, private.store_max_installments(v_pre.store_id));
    v_frequency := 'monthly';
    v_entry := 0;
  end if;
  select case v_frequency when 'weekly' then default_weekly_rate_bps when 'fortnightly' then default_fortnightly_rate_bps else default_addon_rate_bps end
    into v_rate from public.platform_settings where singleton;
  v_entry := least(greatest(coalesce(v_entry, 0), 0), v_amount - 1);
  v_total := (v_amount - v_entry) + v_count::bigint * round(v_amount::numeric * v_rate / 10000)::bigint;
  v_installment := ceil(v_total::numeric / v_count)::bigint;

  insert into public.applications (request_key, store_id, customer_id, status, proposed_sale_amount_cents,
    proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency,
    proposed_first_due_on, sale_description, customer_waiting, created_by, submitted_at, consent_at, origin, buyer_company)
  values (v_pre.id, v_pre.store_id, v_customer.id, 'submitted', v_amount, v_entry, v_count, v_installment,
    v_frequency, v_first_due, nullif(v_pre.product, ''), false, null,
    now(), v_pre.consent_at, 'online_form', v_pre.buyer_company) returning id into v_application;

  for v_file in
    select distinct on (f.slot) f.slot, f.object_path, f.mime_type, f.file_size_bytes
    from public.upload_session_files f where f.session_id = v_pre.upload_session_id and f.store_id = v_pre.store_id
      and f.slot <> case when v_pre.buyer_company is null then 'other_income' else 'payslip' end
    order by f.slot, f.created_at desc, f.id desc
  loop
    v_type := case when v_file.slot = 'bank_statement_1' or v_file.slot = 'bank_statement_2' or v_file.slot = 'bank_statement_3'
      then 'bank_statement' else v_file.slot end;
    if not exists (select 1 from public.application_documents d where d.application_id = v_application and d.object_path = v_file.object_path) then
      insert into public.application_documents (store_id, application_id, document_type, file_name, mime_type,
        file_size_bytes, object_path, statement_month, uploaded_by, active)
      values (v_pre.store_id, v_application, v_type, split_part(v_file.object_path, '/', 4), v_file.mime_type,
        v_file.file_size_bytes, v_file.object_path,
        case when v_type='bank_statement' then
          (date_trunc('month', v_pre.created_at at time zone 'America/Sao_Paulo')
           - make_interval(months => right(v_file.slot,1)::integer))::date
        end, null, true);
    end if;
  end loop;
  update public.pre_applications set application_id = v_application, status = 'converted', handled_at = coalesce(handled_at, now())
    where id = v_pre.id and application_id is null;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_pre.store_id, v_application, null, 'application.submitted', jsonb_build_object(
    'source', 'online_form', 'pre_application_id', v_pre.id, 'estimated_terms', true,
    'amount_defined', v_amount is not null));
  perform private.notify_operators(v_pre.store_id, 'application.submitted', '/operador/solicitacoes/' || v_application,
    v_application, jsonb_build_object('source', 'online_form', 'pre_application_id', v_pre.id));
  return v_application;
end;
$$;
-- end function: public.convert_pre_application

-- function: public.register_upload_session_file
CREATE OR REPLACE FUNCTION public.register_upload_session_file(p_session_id uuid, p_slot text, p_object_path text, p_mime text, p_size bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_session public.upload_sessions; v_pre uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_session from public.upload_sessions where id = p_session_id and expires_at > now() for update;
  if not found then raise exception 'session expired' using errcode = '22023'; end if;
  if left(p_object_path, length(v_session.store_id::text || '/sessions/' || v_session.id::text || '/')) <> v_session.store_id::text || '/sessions/' || v_session.id::text || '/' then
    raise exception 'invalid path' using errcode = '42501';
  end if;
  select id into v_pre from public.pre_applications
    where upload_session_id = p_session_id and store_id = v_session.store_id for update;
  -- Never acknowledge a replacement which cannot reach the already-submitted application.
  if v_pre is not null and exists (
    select 1 from public.pre_applications p where p.id=v_pre
      and (p.application_id is not null or p.status in ('converted','discarded'))
  ) then raise exception 'online form closed' using errcode='P0U01'; end if;
  if (select count(*) from public.upload_session_files where session_id = p_session_id) >= 20 then raise exception 'too many files' using errcode = '54000'; end if;
  insert into public.upload_session_files (session_id, store_id, slot, object_path, mime_type, file_size_bytes, created_at)
    values (p_session_id, v_session.store_id, p_slot, p_object_path, p_mime, p_size, clock_timestamp());
  if v_session.created_by is not null then
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
      values (v_session.created_by, v_session.store_id, 'upload.received', null, jsonb_build_object('slot', p_slot, 'session_id', p_session_id));
  end if;
  if v_pre is not null then perform public.convert_pre_application(v_pre); end if;
end; $$;
-- end function: public.register_upload_session_file

-- function: public.upload_session_info
CREATE OR REPLACE FUNCTION public.upload_session_info(p_token text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_session public.upload_sessions;
begin
  if p_token is null or length(p_token) not between 40 and 60 then return null; end if;
  select * into v_session from public.upload_sessions
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and expires_at > now();
  if not found then return null; end if;
  return jsonb_build_object(
    'session_id', v_session.id, 'store_id', v_session.store_id, 'expires_at', v_session.expires_at,
    'created_at', v_session.created_at,
    'store_name', (select name from public.stores where id = v_session.store_id),
    'closed', exists(select 1 from public.pre_applications p where p.upload_session_id=v_session.id
      and p.store_id=v_session.store_id and (p.application_id is not null or p.status in ('converted','discarded'))),
    'statement_reference', (select to_char(p.created_at at time zone 'America/Sao_Paulo','YYYY-MM-DD')
      from public.pre_applications p where p.upload_session_id=v_session.id and p.store_id=v_session.store_id
      order by p.created_at desc, p.id desc limit 1),
    'company', (select p.buyer_company is not null from public.pre_applications p where p.upload_session_id = v_session.id
      and p.store_id = v_session.store_id order by p.created_at desc, p.id desc limit 1),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('slot', f.slot, 'created_at', f.created_at) order by f.created_at)
      from public.upload_session_files f where f.session_id = v_session.id
    ), '[]'::jsonb)
  );
end;
$$;
-- end function: public.upload_session_info

-- function: private.submit_application_impl
CREATE OR REPLACE FUNCTION private.submit_application_impl(p_application_id uuid, p_documents jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_application public.applications;
  v_document record;
  v_pre public.pre_applications;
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

  -- Store completion binds only the original, visible intake. The CPF alone is not a sale identifier.
  if v_application.status = 'draft' then
    select * into v_pre from public.pre_applications
      where id=v_application.request_key and store_id=v_application.store_id for update;
    if found then
      if not private.pre_application_visible(v_pre.id) or v_pre.status not in ('new','opened')
        or v_pre.application_id is not null
        or (v_pre.buyer_company->>'cnpj') is distinct from (v_application.buyer_company->>'cnpj')
        or not exists (select 1 from public.customers c where c.id=v_application.customer_id
          and c.store_id=v_pre.store_id and c.cpf=v_pre.cpf) then
        raise exception 'online form changed or unavailable' using errcode='P0S01';
      end if;
      update public.pre_applications set application_id=v_application.id, status='converted',
        handled_by=(select auth.uid()), handled_at=now()
        where id=v_pre.id and store_id=v_application.store_id;
    end if;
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
-- end function: private.submit_application_impl
