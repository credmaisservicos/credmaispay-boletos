CREATE OR REPLACE FUNCTION public.customer_agreement_pix_target(p_token text, p_sale_id uuid, p_number integer) RETURNS TABLE(agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return query
  select resolved.agreement_installment_id, resolved.amount_cents, resolved.protocol, resolved.payer_name,
    resolved.payer_cpf, resolved.payer_email, resolved.charge_id, resolved.pix_copy_paste, resolved.pix_expires_at
  from private.customer_agreement_pix_target_before_manual_boleto(p_token, p_sale_id, p_number) resolved
  join public.agreement_installments ai on ai.id = resolved.agreement_installment_id
  where ai.status = 'open' and ai.boleto_url is null and ai.digitable_line is null;
end;
$$;
