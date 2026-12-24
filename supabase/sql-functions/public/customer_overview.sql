CREATE OR REPLACE FUNCTION public.customer_overview(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_result jsonb;
  v_purchase jsonb;
  v_purchases jsonb := '[]'::jsonb;
  v_agreement jsonb;
  v_items jsonb;
  v_sale_id uuid;
  v_allowed boolean;
  v_entry_pix text;
  v_ordinal bigint;
begin
  v_result := private.customer_overview_before_contract_payment_gate(p_token);
  if v_result is null then return null; end if;
  for v_purchase, v_ordinal in
    select value, ordinal from jsonb_array_elements(coalesce(v_result->'purchases', '[]'::jsonb)) with ordinality as purchases(value, ordinal)
  loop
    v_sale_id := (v_purchase->>'sale_id')::uuid;
    v_allowed := private.sale_contract_payment_allowed(v_sale_id);
    v_purchase := v_purchase || jsonb_build_object('contract_payment_allowed', v_allowed);
    if v_allowed and not exists(select 1 from public.sale_contracts c where c.sale_id=v_sale_id) then
      select case when s.status='active' and s.entry_status='pending' and s.entry_charge_id is not null
        and s.entry_charge_expires_at>now()
        and coalesce(s.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then s.entry_pix_copy_paste end
        into v_entry_pix from public.sales s where s.id=v_sale_id
          and v_purchase->>'payment_review_pending' is distinct from 'true'
          and v_purchase->>'payment_update_pending' is distinct from 'true';
      v_purchase := jsonb_set(v_purchase, '{entry_pix}', coalesce(to_jsonb(v_entry_pix), 'null'::jsonb), true);
    end if;
    if not v_allowed then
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
