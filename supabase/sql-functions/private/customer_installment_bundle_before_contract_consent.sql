CREATE OR REPLACE FUNCTION private.customer_installment_bundle_before_contract_consent(p_token text, p_sale_id uuid, p_numbers integer[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and c.cpf = v_cpf
  ) then return null; end if;
  return private.bundle_quote(p_sale_id, p_numbers);
end;
$$;
