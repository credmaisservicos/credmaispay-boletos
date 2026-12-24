CREATE OR REPLACE FUNCTION public.release_contract_pdf(p_sale_id uuid, p_claim_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  delete from private.contract_pdf_claims where sale_id=p_sale_id and claim_id=p_claim_id;
end;
$$;
