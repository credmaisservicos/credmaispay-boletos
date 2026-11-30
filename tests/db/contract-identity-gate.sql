-- Exercise the production RPCs with synthetic identities. Run with the SQL suite's rollback.
do $$
declare
  v_owner uuid := gen_random_uuid();
  v_analyst uuid := gen_random_uuid();
  v_store uuid := gen_random_uuid();
  v_customer uuid := gen_random_uuid();
  v_app uuid;
  v_sale uuid;
  v_sale_ids uuid[] := '{}';
  v_contract public.sale_contracts;
  v_portal text;
  v_session text := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  v_pdf_path text;
  v_pdf_sha256 text := repeat('a', 64);
  v_cpf text := '52998224725';
  v_name text := 'Cliente Identidade QA';
  v_proof uuid;
  v_old_portal text;
  v_challenge text := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  v_nonce bytea := extensions.gen_random_bytes(32);
  v_pdf_claim uuid := gen_random_uuid();
  v_later_claim uuid := gen_random_uuid();
  v_result text;
  v_channel text;
  v_artifact text;
begin
  if has_function_privilege('anon','public.claim_contract_pdf(uuid,text,uuid)','execute')
    or has_function_privilege('authenticated','public.release_contract_pdf(uuid,uuid)','execute') then
    raise exception 'PDF claims must be server-only';
  end if;
  if exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) as roles(role_name)
    where has_table_privilege(role_name, 'private.contract_identity_verifications', 'SELECT,INSERT,UPDATE,DELETE')
  ) then
    raise exception 'an app role can access the proof registry';
  end if;

  insert into auth.users(id, email) values (v_owner, v_owner || '@example.invalid'), (v_analyst, v_analyst || '@example.invalid');
  insert into public.stores(id, name, slug, billing_start_on)
    values (v_store, 'Identidade QA', 'identidade-' || v_store, current_date + 30);
  insert into public.user_memberships(user_id, store_id, role) values (v_owner, v_store, 'store_admin');
  insert into public.user_memberships(user_id, role, operator_role) values (v_analyst, 'operator', 'analyst');
  insert into public.customers(id, store_id, full_name, cpf, phone, email, created_by)
    values (v_customer, v_store, v_name, v_cpf, '', '', v_owner);
  insert into public.customer_sessions(cpf, token_hash)
    values (v_cpf, encode(extensions.digest(v_session, 'sha256'), 'hex'));

  set constraints sales_create_contract, sales_zz_require_contract deferred;
  foreach v_channel in array array['portal_link', 'customer_session', 'counter_verified', 'legacy'] loop
    v_app := gen_random_uuid();
    v_sale := gen_random_uuid();
    insert into public.applications(id, request_key, store_id, customer_id, proposed_sale_amount_cents,
      proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_first_due_on,
      created_by, consent_at)
    values (v_app, gen_random_uuid(), v_store, v_customer, 15000, 0, 1, 15000, current_date + 30, v_owner, now());
    insert into public.sales(id, store_id, application_id, sale_amount_cents, entry_cents,
      installment_count, installment_cents, total_installments_cents, created_by, commission_rate_bps, commission_cents)
    values (v_sale, v_store, v_app, 15000, 0, 1, 15000, 15000, v_owner, 500, 750);
    insert into public.installments(store_id, sale_id, installment_number, due_on, amount_cents)
    values (v_store, v_sale, 1, current_date + 30, 15000);
    v_sale_ids := array_append(v_sale_ids, v_sale);
  end loop;
  set constraints sales_create_contract, sales_zz_require_contract immediate;

  for i in 1..4 loop
    v_sale := v_sale_ids[i];
    v_channel := (array['portal_link', 'customer_session', 'counter_verified', 'legacy'])[i];
    select application_id into strict v_app from public.sales where id = v_sale;
    select * into strict v_contract from public.sale_contracts where sale_id = v_sale;
    if i=1 then
      perform set_config('request.jwt.claims','{"role":"service_role"}',true);
      set local role service_role;
      if public.claim_contract_pdf(v_sale,repeat('c',64),v_pdf_claim) is distinct from 'text_changed'
        or public.claim_contract_pdf(v_sale,v_contract.body_sha256,v_pdf_claim) is distinct from 'ready'
        or public.claim_contract_pdf(v_sale,v_contract.body_sha256,v_later_claim) is distinct from 'processing' then
        raise exception 'only the first PDF claim on the current contract may succeed';
      end if;
      reset role;
      update private.contract_pdf_claims set expires_at=now()-interval '1 second' where sale_id=v_sale;
      set local role service_role;
      if public.claim_contract_pdf(v_sale,v_contract.body_sha256,v_later_claim) is distinct from 'ready' then
        raise exception 'PDF claim could not recover after expiration';
      end if;
      perform public.release_contract_pdf(v_sale,v_pdf_claim);
      if public.claim_contract_pdf(v_sale,v_contract.body_sha256,v_pdf_claim) is distinct from 'processing' then
        raise exception 'an expired claimant released the new claim';
      end if;
      perform public.release_contract_pdf(v_sale,v_later_claim);
      reset role;
    end if;
    if v_contract.identity_required then raise exception 'identity is enabled by default'; end if;
    v_pdf_path := v_sale || '/' || gen_random_uuid() || '.pdf';
    insert into storage.objects(bucket_id, name, user_metadata)
    values ('sale-contracts', v_pdf_path, jsonb_build_object('sha256', v_pdf_sha256));
    v_portal := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
    insert into public.customer_portal_links(store_id, sale_id, token_hash, created_by, expires_at)
    values (v_store, v_sale, encode(extensions.digest(v_portal, 'sha256'), 'hex'), v_owner, now() + interval '1 day');
    insert into public.customer_verifications(application_id, store_id, channel, destination_hint, code_hash, created_by, verified_at)
    values (v_app, v_store, 'email', 'qa@example.invalid', repeat('b', 64), v_owner, now());

    if v_channel='customer_session' then
      update public.customer_sessions set created_at=now()-interval '15 minutes 1 second'
      where token_hash=encode(extensions.digest(v_session,'sha256'),'hex');
      perform set_config('request.jwt.claims','{"role":"service_role"}',true);
      set local role service_role;
      if (public.customer_contract(v_session,v_sale)->>'needs_recent_auth') is distinct from 'true'
        or public.customer_accept_contract_with_evidence(v_session,v_sale,v_name,v_contract.body_sha256,'','',true,now(),v_pdf_sha256,v_pdf_path) is distinct from 'recent_auth_required' then
        raise exception 'an old session can accept a contract without a fresh login code';
      end if;
      v_session:=translate(rtrim(encode(extensions.gen_random_bytes(32),'base64'),'='),'+/','-_');
      if public.start_customer_login(v_cpf,repeat('e',64)) is distinct from 'ok'
         or public.verify_customer_login(v_cpf,repeat('e',64),encode(extensions.digest(v_session,'sha256'),'hex'),'QA') is distinct from 'ok'
         or (public.customer_contract(v_session,v_sale)->>'needs_recent_auth') is distinct from 'false' then
        raise exception 'the verified login code did not reopen contract consent';
      end if;
      reset role;
    end if;

    if v_channel <> 'legacy' then
      update public.sale_contracts set identity_required = true where id = v_contract.id;
      -- Neither an older version (even with the same text), a different body nor a different signer suffices.
      insert into private.contract_identity_verifications(sale_id, template_version, body_sha256, signer_id,
        signer_nonce, signer_binding, document_type, document_sha256, selfie_sha256, consent_version, consented_at, verified_at)
      values
        (v_sale, v_contract.template_version + 1, v_contract.body_sha256, v_customer, v_nonce,
          extensions.hmac(convert_to(v_cpf, 'UTF8'), v_nonce, 'sha256'), 'rg', repeat('a', 64), repeat('b', 64), 1, now(), now()),
        (v_sale, v_contract.template_version, repeat('c', 64), v_customer, v_nonce,
          extensions.hmac(convert_to(v_cpf, 'UTF8'), v_nonce, 'sha256'), 'rg', repeat('a', 64), repeat('b', 64), 1, now(), now()),
        (v_sale, v_contract.template_version, v_contract.body_sha256, v_customer, v_nonce,
          extensions.hmac(convert_to('11144477735', 'UTF8'), v_nonce, 'sha256'), 'cnh', repeat('a', 64), repeat('b', 64), 1, now(), now()),
        (v_sale, v_contract.template_version, v_contract.body_sha256, v_customer, v_nonce,
          extensions.hmac(convert_to(v_cpf, 'UTF8'), v_nonce, 'sha256'), 'cnh', repeat('a', 64), repeat('b', 64), 1,
          v_contract.created_at - interval '1 second', v_contract.created_at),
        (v_sale_ids[4], v_contract.template_version, v_contract.body_sha256, v_customer, v_nonce,
          extensions.hmac(convert_to(v_cpf, 'UTF8'), v_nonce, 'sha256'), 'cnh', repeat('a', 64), repeat('b', 64), 1, now(), now());
    else
      -- Roll back the requirement for a pending pilot contract without changing the purchase.
      update public.sale_contracts set identity_required = true where id = v_contract.id;
      update public.sale_contracts set identity_required = false where id = v_contract.id;
    end if;

    for attempt in 1..(case when v_channel = 'legacy' then 1 else 2 end) loop
      v_result := null;
      begin
        if v_channel = 'counter_verified' then
          perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
          perform set_config('request.headers', jsonb_build_object('x-active-store', v_store)::text, true);
          set local role authenticated;
          v_result := public.store_counter_accept_contract_with_evidence(v_sale, v_name, v_contract.body_sha256, true, now(), v_pdf_sha256, v_pdf_path, '', '');
        else
          perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
          set local role service_role;
          if v_channel = 'customer_session' then
            v_result := public.customer_accept_contract_with_evidence(v_session, v_sale, v_name, v_contract.body_sha256, '', '', true, now(), v_pdf_sha256, v_pdf_path);
          elsif v_channel = 'portal_link' then
            v_result := public.portal_accept_contract_with_identity(v_portal, v_name, v_contract.body_sha256, true, now(), v_pdf_sha256, v_pdf_path, '', '', v_challenge);
          else
            v_result := public.portal_accept_contract_with_evidence(v_portal, v_name, v_contract.body_sha256, true, now(), v_pdf_sha256, v_pdf_path, '', '');
          end if;
        end if;
        reset role;
      exception when sqlstate 'P0I01' then
        reset role;
        v_result := 'identity_required';
      end;

      if v_channel = 'legacy' or (attempt = 2 and v_channel <> 'counter_verified') then
        if v_result is distinct from 'accepted' or not exists (
          select 1 from public.sale_contracts where id = v_contract.id and status = 'accepted'
            and identity_verification_id is not distinct from (case when v_channel = 'legacy' then null else v_proof end)
        ) then
          raise exception 'expected acceptance with the correct immutable evidence on %, got %', v_channel, v_result;
        end if;
        if not exists (select 1 from public.store_payouts where sale_id = v_sale and source = 'advance' and amount_cents = 14250) then
          raise exception 'standard advance was not created after acceptance on %', v_channel;
        end if;
      else
        if v_result is distinct from 'identity_required' or not exists (
          select 1 from public.sale_contracts where id = v_contract.id and status = 'pending' and identity_verification_id is null
        ) or exists (select 1 from public.store_payouts where sale_id = v_sale) then
          raise exception 'identity requirement bypassed on %, got %', v_channel, v_result;
        end if;
        if attempt = 2 then continue; end if;
        insert into private.contract_identity_verifications(sale_id, template_version, body_sha256, signer_id,
          signer_nonce, signer_binding, document_type, document_sha256, selfie_sha256, consent_version, consented_at, verified_at, context_sha256)
        values (v_sale, v_contract.template_version, v_contract.body_sha256, v_customer, v_nonce,
          extensions.hmac(convert_to(v_cpf, 'UTF8'), v_nonce, 'sha256'), 'rg', repeat('a', 64), repeat('b', 64), 1, now(), now(),
          case v_channel when 'portal_link' then encode(extensions.digest('portal:' || v_portal || ':' || v_challenge, 'sha256'), 'hex')
            when 'customer_session' then encode(extensions.digest('session:' || v_session, 'sha256'), 'hex') end)
        returning id into v_proof;
        if v_channel = 'portal_link' then
          v_old_portal := v_portal;
          update public.customer_portal_links
          set created_at = now() - interval '2 minutes'
          where token_hash = encode(extensions.digest(v_old_portal, 'sha256'), 'hex');
          perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
          perform set_config('request.headers', jsonb_build_object('x-active-store', v_store)::text, true);
          set local role authenticated;
          v_portal := public.create_portal_link(v_sale);
          reset role;
          perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
          set local role service_role;
          v_result := public.portal_accept_contract_with_evidence(v_old_portal, v_name, v_contract.body_sha256, true, now(), v_pdf_sha256, v_pdf_path, '', '');
          reset role;
          if v_result is distinct from 'invalid_link' then raise exception 'replaced portal link signed the contract'; end if;
          set local role service_role;
          begin
            perform public.portal_accept_contract_with_identity(v_portal, v_name, v_contract.body_sha256, true, now(), v_pdf_sha256, v_pdf_path, '', '', v_challenge);
            raise exception 'reissued link inherited identity evidence';
          exception when sqlstate 'P0I01' then null;
          end;
          reset role;
          -- A fresh capture requires authenticated storage metadata, followed by a human review.
          v_proof := gen_random_uuid();
          insert into storage.objects(bucket_id, name, user_metadata)
          select 'contract-identity', v_proof || '/' || artifact, jsonb_build_object('sha256', repeat(digit, 64))
          from (values ('document', 'd'), ('document-back', 'e'), ('frame-0', '1'), ('frame-1', '2'), ('frame-2', '3')) as files(artifact, digit);
          set local role service_role;
          if public.submit_contract_identity_capture(v_portal, v_challenge, v_proof, v_contract.body_sha256, 'rg', repeat('a', 64), repeat('e', 64),
                array[repeat('1', 64), repeat('2', 64), repeat('3', 64)], 1) is distinct from 'invalid' then
            raise exception 'capture accepted a hash absent from private storage';
          end if;
          v_result := public.submit_contract_identity_capture(v_portal, v_challenge, v_proof, v_contract.body_sha256, 'rg', repeat('d', 64), repeat('e', 64),
            array[repeat('1', 64), repeat('2', 64), repeat('3', 64)], 2);
          if v_result is distinct from 'submitted' then raise exception 'valid capture returned %', v_result; end if;
          v_result := public.contract_identity_portal_state(v_portal, v_challenge);
          if v_result is distinct from 'pending_review' then raise exception 'saved capture state was %', v_result; end if;
          begin
            perform public.portal_accept_contract_with_identity(v_portal, v_name, v_contract.body_sha256, true, now(), v_pdf_sha256, v_pdf_path, '', '', v_challenge);
            raise exception 'unreviewed capture allowed signing';
          exception when sqlstate 'P0I01' then null;
          end;
          reset role;
          perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
          set local role authenticated;
          begin
            perform public.open_contract_identity_review_artifact(v_proof, 'document');
            raise exception 'store user opened private identity photos';
          exception when insufficient_privilege then null;
          end;
          begin
            perform public.reserve_contract_identity_document_ocr(v_proof);
            raise exception 'store user reserved private document OCR';
          exception when insufficient_privilege then null;
          end;
          reset role;
          perform set_config('request.jwt.claims', jsonb_build_object('sub', v_analyst, 'role', 'authenticated', 'aal', 'aal2')::text, true);
          set local role authenticated;
          if not exists (select 1 from public.list_contract_identity_reviews() where id = v_proof and signer_cpf = v_cpf)
            or public.review_contract_identity(v_proof, 'approved', 'Conferência QA') is distinct from 'review_incomplete' then
            raise exception 'review did not enforce inspection of the relevant evidence';
          end if;
          reset role;
          update private.contract_identity_verifications set consent_version = 1 where id = v_proof;
          set local role authenticated;
          if public.reserve_contract_identity_document_ocr(v_proof) is not null then
            raise exception 'manual consent allowed document OCR';
          end if;
          reset role;
          update private.contract_identity_verifications set consent_version = 2 where id = v_proof;
          set local role authenticated;
          if not exists (select 1 from public.list_contract_identity_reviews() where id = v_proof and document_ocr_available)
            or public.reserve_contract_identity_document_ocr(v_proof) is distinct from
              jsonb_build_object('cpf', v_cpf, 'front_sha256', repeat('d', 64), 'back_sha256', repeat('e', 64)) then
            raise exception 'eligible capture did not reserve the exact document';
          end if;
          if public.reserve_contract_identity_document_ocr(v_proof) is not null
            or exists (select 1 from public.list_contract_identity_reviews() where id = v_proof and document_ocr_available)
            or public.review_contract_identity(v_proof, 'approved', 'Conferência QA') is distinct from 'review_incomplete' then
            raise exception 'OCR was repeated or replaced human review';
          end if;
          -- Automatic check: only consent 4, once, and only a verified face without spoof signal plus the signer's CPF approve.
          reset role;
          perform set_config('request.jwt.claims','{"role":"service_role"}',true);
          set local role service_role;
          if public.contract_identity_auto_input(v_proof) is not null then raise exception 'consent 2 was checked automatically'; end if;
          reset role;
          update private.contract_identity_verifications set consent_version = 4 where id = v_proof;
          set local role service_role;
          if public.contract_identity_auto_input(v_proof)->>'cpf' is distinct from v_cpf then raise exception 'automatic check input missing'; end if;
          if public.contract_identity_auto_input(v_proof) is not null then raise exception 'automatic check ran twice'; end if;
          if public.record_contract_identity_auto_review(v_proof, 'verified', 'no_signal', 'cpf_differs', '{}') is distinct from 'pending' then
            raise exception 'a different CPF was approved automatically';
          end if;
          if public.record_contract_identity_auto_review(v_proof, 'verified', 'suspect', 'cpf_found', '{}') is distinct from 'pending' then
            raise exception 'a spoof signal was approved automatically';
          end if;
          if public.record_contract_identity_auto_review(v_proof, 'failed', 'no_signal', 'cpf_found', '{}') is distinct from 'pending' then
            raise exception 'a different face was approved automatically';
          end if;
          if public.contract_identity_portal_state(v_portal, v_challenge) is distinct from 'pending_review' then
            raise exception 'a doubtful capture left the review queue';
          end if;
          if public.record_contract_identity_auto_review(v_proof, 'verified', 'no_signal', 'cpf_found', '{"cosine":0.9}') is distinct from 'approved' then
            raise exception 'a matching capture was not approved automatically';
          end if;
          if public.contract_identity_portal_state(v_portal, v_challenge) is distinct from 'ready' then
            raise exception 'an automatic approval did not open the signature';
          end if;
          reset role;
          -- Back to a pending manual review so the rest of this script checks the analyst path.
          update private.contract_identity_verifications set review_state = 'pending', reviewed_at = null, reviewed_by = null,
            review_reason = null, verified_at = null, consent_version = 2 where id = v_proof;
          perform set_config('request.jwt.claims', jsonb_build_object('sub', v_analyst, 'role', 'authenticated', 'aal', 'aal2')::text, true);
          set local role authenticated;
          foreach v_artifact in array array['document', 'document-back', 'frame-0', 'frame-1', 'frame-2'] loop
            if public.open_contract_identity_review_artifact(v_proof, v_artifact) is distinct from v_proof || '/' || v_artifact then
              raise exception 'authorized reviewer could not open %', v_artifact;
            end if;
          end loop;
          if public.review_contract_identity(v_proof, 'approved', 'Conferência QA') is distinct from 'approved' then
            raise exception 'review decision was not persisted';
          end if;
          reset role;
          perform set_config('request.jwt.claims','{"role":"service_role"}',true);
          set local role service_role;
          if (select count(*) from public.contract_identity_artifacts_for_cleanup(200) where contract_identity_artifacts_for_cleanup like v_proof || '/%') <> 5 then
            raise exception 'reviewed artifacts were not scheduled for storage deletion';
          end if;
          reset role;
          update public.sale_contracts set created_at = now() - interval '4 days' where id = v_contract.id;
          update private.contract_identity_verifications set consented_at = now() - interval '73 hours',
            verified_at = now() - interval '72 hours', valid_until = now() - interval '1 hour' where id = v_proof;
          set local role service_role;
          if public.contract_identity_portal_state(v_portal, v_challenge) is distinct from 'retry' then
            raise exception 'expired review did not permit a fresh capture';
          end if;
          begin
            perform public.portal_accept_contract_with_identity(v_portal, v_name, v_contract.body_sha256, true, now(), v_pdf_sha256, v_pdf_path, '', '', v_challenge);
            raise exception 'expired review allowed signing';
          exception when sqlstate 'P0I01' then null;
          end;
          reset role;
          update private.contract_identity_verifications set consented_at = now(), verified_at = now(), valid_until = now() + interval '72 hours' where id = v_proof;
          set local role service_role;
          begin
            perform public.portal_accept_contract_with_identity(v_portal, v_name, v_contract.body_sha256, true, now(), v_pdf_sha256, v_pdf_path, '', '', translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_'));
            raise exception 'different browser inherited portal identity evidence';
          exception when sqlstate 'P0I01' then null;
          end;
          reset role;
        elsif v_channel = 'customer_session' then
          set local role service_role;
          begin
            perform public.portal_accept_contract_with_identity(v_portal, v_name, v_contract.body_sha256, true, now(), v_pdf_sha256, v_pdf_path, '', '', v_challenge);
            raise exception 'portal inherited evidence from a customer session';
          exception when sqlstate 'P0I01' then null;
          end;
          reset role;
        end if;
      end if;
    end loop;
    if i=1 then
      perform set_config('request.jwt.claims','{"role":"service_role"}',true);
      set local role service_role;
      if public.claim_contract_pdf(v_sale,v_contract.body_sha256,v_later_claim) is distinct from 'accepted' then
        raise exception 'accepted PDF must be reused';
      end if;
      reset role;
    end if;
  end loop;
end $$;

select 'QA_CONTRACT_IDENTITY_GATE_PASS';
