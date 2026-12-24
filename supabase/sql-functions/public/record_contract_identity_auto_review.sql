CREATE OR REPLACE FUNCTION public.record_contract_identity_auto_review(p_id uuid, p_face text, p_spoof text, p_cpf text, p_evidence jsonb) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
