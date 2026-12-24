CREATE OR REPLACE FUNCTION private.customer_installment_pix_target_before_proof_reconciliation(p_token text, p_sale_id uuid, p_number integer) RETURNS TABLE(installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone, has_boleto boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  return query
    select i.id,
      (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) else 0 end)::bigint,
      a.protocol, c.full_name, c.cpf, c.email, i.provider_charge_id, i.pix_copy_paste, i.pix_expires_at,
      (i.boleto_url is not null or i.digitable_line is not null or (i.provider_charge_id is not null and i.pix_copy_paste is null))
    from public.installments i
    join public.sales s on s.id = i.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and i.installment_number = p_number and c.cpf = v_cpf
      and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null
      and not exists (select 1 from public.sale_payoffs p where p.sale_id = s.id and p.status = 'open' and p.charge_expires_at > now())
      and not exists (select 1 from public.installment_bundles b where b.sale_id=s.id and b.status='open' and b.charge_expires_at>now() and i.id=any(b.installment_ids))
      and not exists (select 1 from public.customer_requests r where r.sale_id=s.id and r.kind='comprovante' and r.status='open');
end;
$$;
