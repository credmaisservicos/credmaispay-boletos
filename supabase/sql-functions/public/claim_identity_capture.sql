CREATE OR REPLACE FUNCTION public.claim_identity_capture(p_token_hash text, p_consent boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return public.claim_identity_capture(p_token_hash, p_consent, 160000);
end; $$;

CREATE OR REPLACE FUNCTION public.claim_identity_capture(p_token_hash text, p_consent boolean, p_lease_ms integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.application_identity_checks; v_doc public.application_documents;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_consent is not true then return jsonb_build_object('error', 'consent_required'); end if;
  if p_lease_ms is null or p_lease_ms not between 130000 and 300000 then raise exception 'invalid capture lease' using errcode = '22023'; end if;
  update public.application_identity_checks set status = 'processing', attempts = attempts + 1, consent_at = now(),
    lease_expires_at = now() + p_lease_ms * interval '1 millisecond'
  where token_hash = p_token_hash and expires_at > now() and attempts < 3
    and (status = 'pending' or (status = 'processing' and coalesce(lease_expires_at, '-infinity'::timestamptz) <= now()))
  returning * into v;
  if not found then
    update public.application_identity_checks set status = 'expired', finished_at = now(), lease_expires_at = null
      where token_hash = p_token_hash and status = 'pending' and expires_at <= now();
    update public.application_identity_checks set status = case when expires_at <= now() then 'expired' else 'inconclusive' end,
      finished_at = now(), lease_expires_at = null, result = jsonb_build_object('reason', 'servico_indisponivel')
    where token_hash = p_token_hash and status = 'processing'
      and coalesce(lease_expires_at, '-infinity'::timestamptz) <= now() and (attempts >= 3 or expires_at <= now());
    return jsonb_build_object('error', 'closed');
  end if;
  select * into v_doc from public.application_documents
  where application_id = v.application_id and store_id = v.store_id and document_type = 'identity' and active and mime_type in ('image/jpeg', 'image/png')
  order by created_at desc limit 1;
  if not found then
    update public.application_identity_checks set status = 'inconclusive', finished_at = now(), lease_expires_at = null,
      result = jsonb_build_object('reason', 'documento_ausente') where id = v.id;
    return jsonb_build_object('error', 'no_document');
  end if;
  return jsonb_build_object('id', v.id, 'attempts', v.attempts + v.unavailable_attempts, 'application_id', v.application_id, 'store_id', v.store_id,
    'document_id', v_doc.id, 'document_path', v_doc.object_path);
end; $$;
