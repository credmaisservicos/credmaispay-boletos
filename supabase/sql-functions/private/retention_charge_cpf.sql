CREATE OR REPLACE FUNCTION private.retention_charge_cpf(p_kind text, p_target uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale uuid; v_cpf text;
begin
  if p_kind='installment' then select sale_id into v_sale from public.installments where id=p_target;
  elsif p_kind='agreement_installment' then select g.sale_id into v_sale from public.agreement_installments i join public.agreements g on g.id=i.agreement_id where i.id=p_target;
  elsif p_kind='entry' then v_sale:=p_target;
  elsif p_kind='payoff' then select sale_id into v_sale from public.sale_payoffs where id=p_target;
  elsif p_kind='bundle' then select sale_id into v_sale from public.installment_bundles where id=p_target;
  end if;
  select c.cpf into v_cpf from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where s.id=v_sale;
  return v_cpf;
end $$;
