CREATE OR REPLACE FUNCTION public.submit_contract_identity_capture(p_token text, p_identity_challenge text, p_id uuid, p_body_sha256 text, p_document_type text, p_document_sha256 text, p_document_back_sha256 text, p_frame_sha256 text[], p_consent_version integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;
