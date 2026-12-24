CREATE OR REPLACE FUNCTION public.open_contract_identity_review_artifact(p_id uuid, p_artifact text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_review record;
begin
  if not (select private.operator_can('credit')) then raise exception 'access denied' using errcode = '42501'; end if;
  if p_artifact is null or p_artifact not in ('document', 'document-back', 'frame-0', 'frame-1', 'frame-2') then return null; end if;
  select e.id, s.store_id, s.application_id, e.document_back_sha256
    into v_review
  from private.contract_identity_verifications e
  join public.sales s on s.id = e.sale_id
  where e.id = p_id;
  if not found or p_artifact = 'document-back' and v_review.document_back_sha256 is null then return null; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'contract-identity' and name = p_id || '/' || p_artifact) then return null; end if;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, v_review.application_id, (select auth.uid()), 'contract.identity_evidence_opened',
    jsonb_build_object('capture_id', p_id, 'artifact', p_artifact));
  return p_id || '/' || p_artifact;
end;
$$;
