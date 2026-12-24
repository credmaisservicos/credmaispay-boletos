CREATE OR REPLACE FUNCTION private.customer_installment_pix_target_before_contract_consent(p_token text, p_sale_id uuid, p_number integer) RETURNS TABLE(installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone, has_boleto boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.customer_session_cpf(p_token) is null then raise exception 'session required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(p_sale_id) then return; end if;
  return query select * from private.customer_installment_pix_target_before_proof_reconciliation(p_token, p_sale_id, p_number);
end; $$;
