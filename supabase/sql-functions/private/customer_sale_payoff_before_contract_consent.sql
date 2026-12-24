CREATE OR REPLACE FUNCTION private.customer_sale_payoff_before_contract_consent(p_token text, p_sale_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if private.customer_session_cpf(p_token) is null then raise exception 'session required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(p_sale_id) then return null; end if;
  return private.customer_sale_payoff_before_proof_reconciliation(p_token, p_sale_id);
end; $$;
