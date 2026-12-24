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
