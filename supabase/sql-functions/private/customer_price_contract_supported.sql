CREATE OR REPLACE FUNCTION private.customer_price_contract_supported(p_body text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select coalesce(p_body like '%Preço à vista da compra: {{valor_venda}}%' and p_body like '%{{valor_financiado}}%'
    and p_body like '%{{cet_anual}}%' and p_body like '%{{total_a_prazo}}%',false);
$$;
