CREATE OR REPLACE FUNCTION private.customer_overview_before_entry_contract_consent(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_result jsonb;
  v_purchase jsonb;
  v_purchases jsonb := '[]'::jsonb;
  v_items jsonb;
  v_agreement jsonb;
  v_sale_id uuid;
  v_review boolean;
  v_update boolean;
  v_ordinal bigint;
begin
  v_result := private.customer_overview_before_payment_proof_reconciliation(p_token);
  if v_result is null then return null; end if;
  for v_purchase, v_ordinal in
    select value, ordinal from jsonb_array_elements(coalesce(v_result->'purchases', '[]'::jsonb)) with ordinality as purchases(value, ordinal)
  loop
    v_sale_id := (v_purchase->>'sale_id')::uuid;
    select exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open')
      into v_review;
    v_update := not v_review and exists(select 1 from public.sale_payment_creations c
      where c.sale_id = v_sale_id and c.kind = 'payment_proof' and c.expires_at > now());
    v_purchase := v_purchase || jsonb_build_object('payment_review_pending', v_review, 'payment_update_pending', v_update);
    if v_review or v_update then
      v_purchase := jsonb_set(v_purchase, '{entry_pix}', 'null'::jsonb, true);
      select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
      from jsonb_array_elements(coalesce(v_purchase->'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
      v_purchase := jsonb_set(v_purchase, '{installments}', v_items, true);
      v_agreement := v_purchase->'agreement';
      if jsonb_typeof(v_agreement) = 'object' then
        select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
        from jsonb_array_elements(coalesce(v_agreement->'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
        v_agreement := jsonb_set(v_agreement, '{installments}', v_items, true);
        v_purchase := jsonb_set(v_purchase, '{agreement}', v_agreement, true);
      end if;
    end if;
    v_purchases := v_purchases || jsonb_build_array(v_purchase);
  end loop;
  return jsonb_set(v_result, '{purchases}', v_purchases, true);
end; $$;
