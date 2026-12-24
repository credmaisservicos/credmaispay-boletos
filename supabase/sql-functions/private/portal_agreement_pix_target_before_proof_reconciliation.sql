CREATE OR REPLACE FUNCTION private.portal_agreement_pix_target_before_proof_reconciliation(p_token text, p_number integer) RETURNS TABLE(agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text, charge_id text, pix_copy_paste text, pix_expires_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_sale_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if p_number is null or p_number not between 1 and 360
    or exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open') then return; end if;
  return query
    select ai.id,
      (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents((select a.sale_id from public.agreements a where a.id=ai.agreement_id), ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
      a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and ai.number = p_number and s.status = 'active' and ag.status = 'active' and ai.status = 'open'
      and not exists(select 1 from public.customer_requests r where r.sale_id = s.id and r.kind = 'comprovante' and r.status = 'open');
end; $_$;
