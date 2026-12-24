CREATE OR REPLACE FUNCTION private.customer_overview_before_contract_payment_gate(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_result jsonb;
  v_purchase jsonb;
  v_purchases jsonb := '[]'::jsonb;
  v_sale_id uuid;
  v_ordinal bigint;
begin
  v_result := private.customer_overview_before_entry_contract_consent(p_token);
  if v_result is null then return null; end if;
  for v_purchase, v_ordinal in
    select value, ordinal from jsonb_array_elements(coalesce(v_result->'purchases', '[]'::jsonb)) with ordinality as purchases(value, ordinal)
  loop
    v_sale_id := (v_purchase->>'sale_id')::uuid;
    if not exists(select 1 from public.sale_contracts c where c.sale_id = v_sale_id and c.status = 'accepted') then
      v_purchase := jsonb_set(v_purchase, '{entry_pix}', 'null'::jsonb, true);
    end if;
    v_purchases := v_purchases || jsonb_build_array(v_purchase);
  end loop;
  return jsonb_set(v_result, '{purchases}', v_purchases, true);
end; $$;
