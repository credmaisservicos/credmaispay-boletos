CREATE OR REPLACE FUNCTION public.customer_contract(p_token text, p_sale_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token); v_contract public.sale_contracts;
begin
  if v_cpf is null then return null; end if;
  select sc.* into v_contract from public.sale_contracts sc
    join public.sales s on s.id = sc.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where sc.sale_id = p_sale_id and c.cpf = v_cpf and sc.status <> 'cancelled'
      and (s.buyer_company is null or s.buyer_company->>'representative_cpf' = v_cpf);
  if not found then return null; end if;
  return jsonb_build_object('body', v_contract.body, 'sha256', v_contract.body_sha256,
    'version', v_contract.template_version, 'status', v_contract.status, 'accepted_at', v_contract.accepted_at,
    'accepted_name', v_contract.accepted_name, 'accepted_pdf_sha256', v_contract.accepted_pdf_sha256,
    'accepted_pdf_path', v_contract.accepted_pdf_path,
    'needs_recent_auth', v_contract.status = 'pending' and not private.customer_session_recent_for_contract(p_token),
    'cash_price_cents', (select s.cash_price_cents from public.sales s where s.id = v_contract.sale_id));
end;
$$;
