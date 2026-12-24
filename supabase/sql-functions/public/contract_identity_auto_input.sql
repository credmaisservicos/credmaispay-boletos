CREATE OR REPLACE FUNCTION public.contract_identity_auto_input(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
