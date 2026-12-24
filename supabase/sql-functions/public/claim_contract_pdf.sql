CREATE OR REPLACE FUNCTION public.claim_contract_pdf(p_sale_id uuid, p_body_sha256 text, p_claim_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_status text; v_sha256 text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select status,body_sha256 into v_status,v_sha256 from public.sale_contracts where sale_id=p_sale_id for update;
  if v_status='accepted' then return 'accepted'; end if;
  if v_status is distinct from 'pending' or v_sha256 is distinct from p_body_sha256 then return 'text_changed'; end if;
  -- Retain a crashed claim for longer than the five-minute acceptance-evidence window.
  insert into private.contract_pdf_claims as claims(sale_id,claim_id,expires_at)
    values(p_sale_id,p_claim_id,now()+interval '6 minutes')
    on conflict(sale_id) do update set claim_id=excluded.claim_id,expires_at=excluded.expires_at
    where claims.expires_at<=now();
  if found then return 'ready'; end if;
  return 'processing';
end;
$$;
