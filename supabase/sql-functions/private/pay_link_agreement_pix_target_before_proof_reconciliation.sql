CREATE OR REPLACE FUNCTION private.pay_link_agreement_pix_target_before_proof_reconciliation(p_token text, p_number integer) RETURNS TABLE(agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  return query
    select ai.id,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents((select a.sale_id from public.agreements a where a.id=ai.agreement_id), ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and ai.number = p_number and ag.status = 'active' and ai.status = 'open';
end;
$$;
