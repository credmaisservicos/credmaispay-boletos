-- Faster signature: consent versions 3 (automatic face comparison) and 4 (also the assisted CPF reading) are accepted,
-- and a capture under consent 4 can be approved automatically when the face matches and the CPF is the signer's.
create or replace function public.submit_contract_identity_capture(
  p_token text, p_identity_challenge text, p_id uuid, p_body_sha256 text, p_document_type text, p_document_sha256 text,
  p_document_back_sha256 text, p_frame_sha256 text[], p_consent_version integer
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_link public.customer_portal_links; v_contract public.sale_contracts; v_sale public.sales;
  v_customer public.customers; v_context text; v_nonce bytea; v_cpf text;
  v_state text; v_hash text; v_index integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  v_context := private.contract_identity_context('portal', p_token, p_identity_challenge);
  if v_context is null or p_id is null or p_consent_version is null or p_consent_version not in (1, 2, 3, 4)
    or p_document_type is null or p_document_type not in ('rg', 'cnh')
    or p_document_sha256 is null or p_document_sha256 !~ '^[0-9a-f]{64}$'
    or p_document_back_sha256 is not null and p_document_back_sha256 !~ '^[0-9a-f]{64}$'
    or coalesce(cardinality(p_frame_sha256), 0) <> 3 or array_position(p_frame_sha256, null) is not null
    or array_to_string(p_frame_sha256, ',') !~ '^[0-9a-f]{64}(,[0-9a-f]{64}){2}$'
    or p_document_sha256 = any(p_frame_sha256) or p_document_back_sha256 = any(p_frame_sha256)
    or (select count(distinct hash) from unnest(p_frame_sha256) as hashes(hash)) < 2
    then return 'invalid'; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found then return 'closed'; end if;
  select * into v_sale from public.sales where id = v_link.sale_id and status = 'active' for update;
  if not found then return 'closed'; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_sale.id and status = 'pending' and identity_required for update;
  if not found then return 'closed'; end if;
  v_state := public.contract_identity_portal_state(p_token, p_identity_challenge);
  if v_state not in ('collect', 'retry') then return v_state; end if;
  if v_contract.body_sha256 is distinct from p_body_sha256 then return 'text_changed'; end if;
  if exists (select 1 from private.contract_identity_verifications
    where sale_id = v_sale.id and portal_link_id is not null and frame_sha256 && p_frame_sha256)
    then return 'duplicate'; end if;

  if not exists (select 1 from storage.objects where bucket_id = 'contract-identity' and name = p_id || '/document'
      and user_metadata->>'sha256' = p_document_sha256)
    or p_document_back_sha256 is not null and not exists (select 1 from storage.objects
      where bucket_id = 'contract-identity' and name = p_id || '/document-back' and user_metadata->>'sha256' = p_document_back_sha256)
    then return 'invalid'; end if;
  foreach v_hash in array p_frame_sha256 loop
    if not exists (select 1 from storage.objects where bucket_id = 'contract-identity' and name = p_id || '/frame-' || v_index
      and user_metadata->>'sha256' = v_hash) then return 'invalid'; end if;
    v_index := v_index + 1;
  end loop;
  select c.* into strict v_customer from public.customers c join public.applications a on a.customer_id = c.id where a.id = v_sale.application_id;
  v_cpf := case when v_sale.buyer_company is null then v_customer.cpf else v_sale.buyer_company->>'representative_cpf' end;
  if v_cpf is null or v_cpf !~ '^[0-9]{11}$' then return 'closed'; end if;
  v_nonce := extensions.gen_random_bytes(32);
  insert into private.contract_identity_verifications (id, sale_id, template_version, body_sha256, signer_id, signer_nonce, signer_binding,
    document_type, document_sha256, document_back_sha256, selfie_sha256, frame_sha256, consent_version, consented_at,
    context_sha256, portal_link_id, review_state, valid_until)
  values (p_id, v_sale.id, v_contract.template_version, v_contract.body_sha256, v_customer.id, v_nonce,
    extensions.hmac(convert_to(v_cpf, 'UTF8'), v_nonce, 'sha256'), p_document_type, p_document_sha256, p_document_back_sha256,
    p_frame_sha256[1], p_frame_sha256, p_consent_version, now(), v_context, v_link.id, 'pending', now() + interval '72 hours');
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'contract.identity_submitted', jsonb_build_object('capture_id', p_id, 'sale_id', v_sale.id, 'version', v_contract.template_version));
  return 'submitted';
end;
$$;

create or replace function public.reserve_contract_identity_document_ocr(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_review record; v_front text; v_back text;
begin
  if not (select private.operator_can('credit')) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found then return null; end if;
  perform 1 from public.sales where id = v_review.sale_id for update;
  perform 1 from public.sale_contracts where sale_id = v_review.sale_id for update;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found then return null; end if;
  update private.contract_identity_verifications set document_ocr_reserved_at = now()
  where id = p_id and consent_version in (2, 4) and document_ocr_reserved_at is null
  returning document_sha256, document_back_sha256 into v_front, v_back;
  if not found then return null; end if;

  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, v_review.application_id, (select auth.uid()), 'contract.identity_document_ocr_reserved',
    jsonb_build_object('capture_id', p_id));
  return jsonb_build_object('cpf', v_review.signer_cpf, 'front_sha256', v_front, 'back_sha256', v_back);
end;
$$;

-- Automatic check of a contract identity capture (consent 4 only: the client was told the comparison is automatic and
-- agreed to the CPF reading). The app compares the face with the document and reads the document CPF; only a verified
-- face, without spoof signal, and the signer's own CPF approve. Anything else stays pending for the analyst.
alter table private.contract_identity_verifications add column auto_checked_at timestamptz;

create function public.contract_identity_auto_input(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_review record; v_front text; v_back text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found then return null; end if;
  update private.contract_identity_verifications set auto_checked_at = now(), document_ocr_reserved_at = coalesce(document_ocr_reserved_at, now())
  where id = p_id and consent_version = 4 and auto_checked_at is null and review_state = 'pending'
  returning document_sha256, document_back_sha256 into v_front, v_back;
  if not found then return null; end if;
  return jsonb_build_object('cpf', v_review.signer_cpf, 'front_sha256', v_front, 'back_sha256', v_back, 'has_back', v_review.has_back);
end;
$$;
revoke all on function public.contract_identity_auto_input(uuid) from public, anon, authenticated;
grant execute on function public.contract_identity_auto_input(uuid) to service_role;

create function public.record_contract_identity_auto_review(p_id uuid, p_face text, p_spoof text, p_cpf text, p_evidence jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare v_review record; v_approved boolean;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_evidence is null or jsonb_typeof(p_evidence) <> 'object' or pg_column_size(p_evidence) > 4000 then raise exception 'invalid evidence' using errcode = '22023'; end if;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found then return 'closed'; end if;
  perform 1 from public.sales where id = v_review.sale_id for update;
  perform 1 from public.sale_contracts where sale_id = v_review.sale_id for update;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found then return 'closed'; end if;
  v_approved := p_face = 'verified' and p_spoof = 'no_signal' and p_cpf = 'cpf_found'
    and exists (select 1 from private.contract_identity_verifications where id = p_id and consent_version = 4 and auto_checked_at is not null);
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, v_review.application_id, null, 'contract.identity_auto_checked',
    jsonb_build_object('capture_id', p_id, 'sale_id', v_review.sale_id, 'face', left(p_face, 20), 'spoof', left(p_spoof, 20),
      'cpf', left(p_cpf, 20), 'approved', v_approved) || jsonb_build_object('evidence', p_evidence));
  if not v_approved then return 'pending'; end if;
  update private.contract_identity_verifications set review_state = 'approved', reviewed_at = now(), reviewed_by = null,
    review_reason = 'Aprovação automática: rosto compatível com o documento, sem sinal de fraude, e CPF do documento igual ao do contrato.',
    verified_at = now()
  where id = p_id and review_state = 'pending';
  if not found then return 'closed'; end if;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, v_review.application_id, null, 'contract.identity_reviewed',
    jsonb_build_object('capture_id', p_id, 'sale_id', v_review.sale_id, 'decision', 'approved', 'automatic', true));
  return 'approved';
end;
$$;
revoke all on function public.record_contract_identity_auto_review(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_contract_identity_auto_review(uuid, text, text, text, jsonb) to service_role;
notify pgrst, 'reload schema';
