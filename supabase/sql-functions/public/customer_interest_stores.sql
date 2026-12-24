CREATE OR REPLACE FUNCTION public.customer_interest_stores(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(x order by x.name) from (select id,name,city,state,private.store_max_installments(id) as max_installments from public.stores where active and slug not like 'loja-teste-qa-%') x),'[]'::jsonb);
end; $$;
