CREATE OR REPLACE FUNCTION public.save_store_terms_pdf_copy(p_acceptance uuid, p_claim uuid, p_pdf_base64 text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_bytes bytea; v_hash text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_pdf_base64 is null or length(p_pdf_base64)>1398104 then return null; end if;
  v_bytes:=decode(p_pdf_base64,'base64');
  if substring(v_bytes from 1 for 5)<>convert_to('%PDF-','UTF8') or octet_length(v_bytes)>1048576 then return null; end if;
  update private.store_terms_pdf_copies set pdf_bytes=v_bytes where acceptance_id=p_acceptance and claim_id=p_claim
    and claim_until>now() and (pdf_bytes is null or pdf_bytes=v_bytes) returning pdf_sha256 into v_hash;
  return v_hash;
end;
$$;
