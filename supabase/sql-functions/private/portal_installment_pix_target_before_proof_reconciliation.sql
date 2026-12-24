CREATE OR REPLACE FUNCTION private.portal_installment_pix_target_before_proof_reconciliation(p_token text, p_number integer) RETURNS TABLE(installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone, has_boleto boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_sale_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  return query
    select i.id,
           (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email,
           i.provider_charge_id, i.pix_copy_paste, i.pix_expires_at,
           (i.provider_charge_id is not null and i.pix_copy_paste is null)
    from public.installments i
    join public.sales s on s.id = i.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and i.installment_number = p_number
      and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null;
end;
$_$;
