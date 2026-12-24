CREATE OR REPLACE FUNCTION private.portal_installment_pix_target_before_contract_consent(p_token text, p_number integer) RETURNS TABLE(installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone, has_boleto boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_sale_id uuid;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(v_sale_id) then return; end if;
  return query select * from private.portal_installment_pix_target_before_proof_reconciliation(p_token, p_number);
end; $_$;
