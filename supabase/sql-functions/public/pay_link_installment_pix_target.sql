CREATE OR REPLACE FUNCTION public.pay_link_installment_pix_target(p_token text, p_number integer) RETURNS TABLE(installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone, has_boleto boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale_id uuid := private.payment_link_sale(p_token);
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(v_sale_id) then return; end if;
  return query select * from private.pay_link_installment_pix_target_before_proof_reconciliation(p_token, p_number);
end; $$;
