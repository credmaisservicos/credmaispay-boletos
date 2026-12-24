CREATE OR REPLACE FUNCTION public.claim_store_terms_pdf_copy(p_claim uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_copy private.store_terms_pdf_copies;
begin
  if (select auth.role()) is distinct from 'service_role' or p_claim is null then
    raise exception 'service role and claim required' using errcode='42501';
  end if;
  update private.store_terms_pdf_copies q set claim_id=p_claim,claim_until=now()+interval '2 minutes',
      first_claim_at=coalesce(q.first_claim_at,now())
  where q.acceptance_id=(
    select c.acceptance_id from private.store_terms_pdf_copies c
    where c.email_accepted_at is null and c.next_attempt_at<=now()
      and (c.claim_until is null or c.claim_until<=now())
      and (c.pdf_bytes is null or c.first_claim_at is null or c.first_claim_at>now()-interval '23 hours')
    order by c.next_attempt_at,c.acceptance_id limit 1 for update skip locked
  ) returning q.* into v_copy;
  if not found then return null; end if;
  -- Resend deduplicates for 24 hours. Keep a margin for processing and clock differences.
  return (select jsonb_build_object('acceptance_id',a.id,'recipient',v_copy.recipient,
    'evidence',case when v_copy.pdf_bytes is null then private.store_terms_pdf_evidence(a) end,
    'pdf_base64',encode(v_copy.pdf_bytes,'base64'),'pdf_sha256',v_copy.pdf_sha256,
    'may_email',v_copy.first_claim_at>now()-interval '23 hours')
    from public.store_terms_acceptances a where a.id=v_copy.acceptance_id);
end;
$$;
