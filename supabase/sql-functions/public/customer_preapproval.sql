CREATE OR REPLACE FUNCTION public.customer_preapproval(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return (select jsonb_build_object('amount_cents', p.amount_cents, 'max_installments', p.max_installments, 'valid_until', p.valid_until)
    from public.cpf_preapprovals p where p.cpf = v_cpf and p.revoked_at is null and p.valid_until >= (now() at time zone 'America/Sao_Paulo')::date);
end; $$;
