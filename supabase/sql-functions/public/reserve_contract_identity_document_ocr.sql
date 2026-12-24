CREATE OR REPLACE FUNCTION public.reserve_contract_identity_document_ocr(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
