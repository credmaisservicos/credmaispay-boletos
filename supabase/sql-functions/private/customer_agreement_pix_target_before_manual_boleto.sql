CREATE OR REPLACE FUNCTION private.customer_agreement_pix_target_before_manual_boleto(p_token text, p_sale_id uuid, p_number integer) RETURNS TABLE(agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  if not exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
    where s.id=p_sale_id and c.cpf=v_cpf and private.sale_contract_payment_allowed(s.id)) then return; end if;
  return query select * from private.customer_agreement_pix_target_before_contract_consent(p_token, p_sale_id, p_number);
end; $$;
