-- Exercise the actual deferred contract snapshot and each existing evidence RPC for a company sale.
do $$
declare
  v_owner uuid := gen_random_uuid();
  v_operator uuid := gen_random_uuid();
  v_store uuid := gen_random_uuid();
  v_customer uuid := gen_random_uuid();
  v_app uuid;
  v_document uuid;
  v_sale uuid;
  v_sales uuid[] := '{}';
  v_channel text;
  v_channels text[] := array['portal_link', 'customer_session', 'counter_verified'];
  v_cnpj text := '11444777000161';
  v_representative text := 'Representante Autorizado QA';
  v_cpf text := '52998224725';
  v_company text := 'Transportadora QA Ltda';
  v_updated_name text := 'Cadastro Atualizado QA';
  v_session text := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  v_other_session text := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  v_portal text;
  v_pdf_hash text := repeat('a', 64);
  v_pdf_path text;
  v_contract public.sale_contracts;
  v_outcome text;
  v_name text;
  v_version integer;
  v_rejected boolean := false;
begin
  insert into auth.users(id, email) values (v_owner, v_owner || '@example.invalid'), (v_operator, v_operator || '@example.invalid');
  insert into public.stores(id, name, slug, segment, billing_start_on)
  values (v_store, 'Pneus Contrato QA', 'pneus-contrato-' || v_store, 'pneus', current_date + 30);
  insert into public.user_memberships(user_id, store_id, role) values (v_owner, v_store, 'store_admin');
  insert into public.user_memberships(user_id, role, operator_role) values (v_operator, 'operator', 'admin');
  insert into public.customers(id, store_id, full_name, cpf, phone, email, created_by)
  values (v_customer, v_store, v_representative, v_cpf, '', '', v_owner);
  insert into public.customer_sessions(cpf, token_hash) values
    (v_cpf, encode(extensions.digest(v_session, 'sha256'), 'hex')),
    ('11144477735', encode(extensions.digest(v_other_session, 'sha256'), 'hex'));

  set constraints sales_create_contract, sales_zz_require_contract deferred;
  for i in 1..cardinality(v_channels) loop
    v_app := gen_random_uuid();
    v_document := gen_random_uuid();
    v_sale := gen_random_uuid();
    insert into public.applications(id, request_key, store_id, customer_id, proposed_sale_amount_cents,
      proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_first_due_on,
      created_by, consent_at, sale_description, buyer_company)
    values (v_app, gen_random_uuid(), v_store, v_customer, 15000, 0, 1, 15000, current_date + 30, v_owner, now(),
      'Pneus da frota QA', jsonb_build_object('cnpj', v_cnpj, 'legal_name', v_company, 'address', 'Rua das Frotas, 100'));
    insert into public.application_documents(id, store_id, application_id, document_type, file_name,
      mime_type, file_size_bytes, object_path, uploaded_by)
    values (v_document, v_store, v_app, 'other_income', 'contrato-social.pdf', 'application/pdf', 1024,
      v_store || '/' || v_app || '/' || v_document || '.pdf', v_owner);
    -- Exercise the contract boundary from a verified application fixture. Approval is covered separately.
    update public.applications set company_rep_verification = jsonb_build_object(
      'document_id', v_document, 'verified_by', v_operator, 'verified_at', now(),
      'representative_name', v_representative, 'representative_cpf', v_cpf
    ) where id = v_app;
    insert into public.sales(id, store_id, application_id, sale_amount_cents, entry_cents,
      installment_count, installment_cents, total_installments_cents, created_by, commission_rate_bps, commission_cents)
    values (v_sale, v_store, v_app, 15000, 0, 1, 15000, 15000, v_owner, 500, 750);
    insert into public.installments(store_id, sale_id, installment_number, due_on, amount_cents)
    values (v_store, v_sale, 1, current_date + 30, 15000);
    v_sales := array_append(v_sales, v_sale);
  end loop;
  set constraints sales_create_contract, sales_zz_require_contract immediate;

  update public.customers set full_name = v_updated_name where id = v_customer;
  select coalesce(max(version), 0) + 1 into v_version from public.contract_templates;
  insert into public.contract_templates(version, body) values (v_version, repeat('Modelo sem identificação adequada. ', 2));
  begin
    perform private.render_contract(v_sales[1]);
  exception when invalid_parameter_value then
    if sqlerrm <> 'business contract template incompatible' then raise; end if;
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'incompatible template rendered a company contract'; end if;
  delete from public.contract_templates where version = v_version;

  for i in 1..cardinality(v_channels) loop
    v_sale := v_sales[i];
    v_channel := v_channels[i];
    select application_id into v_app from public.sales where id = v_sale;
    if exists (select 1 from public.store_payouts where sale_id=v_sale) then raise exception 'company sale anticipated before signature'; end if;
    select * into v_contract from public.sale_contracts where sale_id = v_sale;
    if v_contract.body is null or v_contract.body not like '%EMPRESA COMPRADORA: Transportadora QA Ltda, CNPJ 11.444.777/0001-61%'
      or v_contract.body not like '%REPRESENTANTE DA EMPRESA: Representante Autorizado QA, CPF 529.982.247-25%'
      or v_contract.body not like '%Rua das Frotas, 100%' or v_contract.body like '%{{%'
      or v_contract.body_sha256 is distinct from encode(extensions.digest(v_contract.body, 'sha256'), 'hex') then
      raise exception 'company contract has the wrong debtor, representative, address, or digest';
    end if;

    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_operator, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    set local role authenticated;
    perform public.regenerate_sale_contract(v_sale);
    reset role;
    if not exists (select 1 from public.sale_contracts where sale_id = v_sale and body_sha256 = v_contract.body_sha256) then
      raise exception 'regenerating the pending contract changed the frozen parties';
    end if;

    v_pdf_path := v_sale || '/' || gen_random_uuid() || '.pdf';
    insert into storage.objects(bucket_id, name, user_metadata) values ('sale-contracts', v_pdf_path, jsonb_build_object('sha256', v_pdf_hash));
    if v_channel = 'portal_link' then
      v_portal := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
      insert into public.customer_portal_links(store_id, sale_id, token_hash, created_by, expires_at)
      values(v_store, v_sale, encode(extensions.digest(v_portal, 'sha256'), 'hex'), v_owner, now() + interval '1 day');
    elsif v_channel = 'counter_verified' then
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      perform set_config('request.headers', jsonb_build_object('x-active-store', v_store)::text, true);
      set local role authenticated;
      v_outcome := public.store_counter_accept_contract_with_evidence(v_sale, v_representative, v_contract.body_sha256, true, now(), v_pdf_hash, v_pdf_path, '', '');
      reset role;
      if v_outcome is distinct from 'not_verified' then raise exception 'counter bypassed verification'; end if;
      insert into public.customer_verifications(application_id, store_id, channel, destination_hint, code_hash, created_by, verified_at)
      values (v_app, v_store, 'email', 'qa@example.invalid', repeat('b', 64), v_owner, now());
    else
      perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
      set local role service_role;
      v_outcome := public.customer_accept_contract_with_evidence(v_other_session, v_sale, v_representative, v_contract.body_sha256, '', '', true, now(), v_pdf_hash, v_pdf_path);
      reset role;
      if v_outcome is distinct from 'no_contract' then raise exception 'another CPF could sign the company contract'; end if;
    end if;

    foreach v_name in array array[v_company, v_updated_name, v_representative] loop
      if v_channel = 'counter_verified' then
        perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        set local role authenticated;
        v_outcome := public.store_counter_accept_contract_with_evidence(v_sale, v_name, v_contract.body_sha256, true, now(), v_pdf_hash, v_pdf_path, '', '');
      else
        perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
        set local role service_role;
        if v_channel = 'portal_link' then
          v_outcome := public.portal_accept_contract_with_evidence(v_portal, v_name, v_contract.body_sha256, true, now(), v_pdf_hash, v_pdf_path, '', '');
        else
          v_outcome := public.customer_accept_contract_with_evidence(v_session, v_sale, v_name, v_contract.body_sha256, '', '', true, now(), v_pdf_hash, v_pdf_path);
        end if;
      end if;
      reset role;
      if v_outcome is distinct from (case when v_name = v_representative then 'accepted' else 'name_mismatch' end) then
        raise exception 'unexpected % outcome for %: %', v_channel, v_name, v_outcome;
      end if;
    end loop;

    if not exists (select 1 from public.sale_contracts where sale_id = v_sale and status = 'accepted'
      and accepted_name = v_representative and accepted_sha256 = body_sha256 and accepted_pdf_sha256 = v_pdf_hash
      and accepted_pdf_path = v_pdf_path and accepted_channel = v_channel) then
      raise exception 'accepted company evidence was not recorded for %', v_channel;
    end if;
    if not exists (select 1 from public.store_payouts where sale_id=v_sale and store_id=v_store and source='advance' and status='awaiting_approval' and amount_cents=14250) then
      raise exception 'accepted company contract did not create the standard net advance';
    end if;
  end loop;

  perform set_config('qa.company_contract.sale', v_sales[1]::text, true);
  perform set_config('qa.company_contract.store', v_store::text, true);
  perform set_config('qa.company_contract.owner', v_owner::text, true);
  perform set_config('qa.company_contract.representative_cpf', v_cpf, true);
  perform set_config('qa.company_contract.cnpj', v_cnpj, true);
end $$;
