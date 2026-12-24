CREATE OR REPLACE FUNCTION public.portal_view(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_result jsonb;
  v_sale_id uuid;
  v_allowed boolean;
  v_items jsonb;
  v_agreement jsonb;
  v_entry_pix text;
  v_entry_pix_expires_at timestamptz;
begin
  v_result := private.portal_view_before_contract_payment_gate(p_token);
  if v_result is null then return null; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then return null; end if;
  v_allowed := private.sale_contract_payment_allowed(v_sale_id);
  v_result := v_result || jsonb_build_object('contract_payment_allowed', v_allowed);
  if v_allowed and not exists(select 1 from public.sale_contracts c where c.sale_id=v_sale_id) then
    select case when s.status='active' and s.entry_status='pending' and s.entry_charge_id is not null
      and s.entry_charge_expires_at>now()
      and coalesce(s.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then s.entry_pix_copy_paste end,
      case when s.status='active' and s.entry_status='pending' and s.entry_charge_id is not null
        and s.entry_charge_expires_at>now()
        and coalesce(s.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then s.entry_charge_expires_at end
      into v_entry_pix, v_entry_pix_expires_at from public.sales s where s.id=v_sale_id
        and v_result->>'payment_review_pending' is distinct from 'true'
        and v_result->>'payment_update_pending' is distinct from 'true';
    v_result := jsonb_set(v_result, '{entry_pix}', coalesce(to_jsonb(v_entry_pix), 'null'::jsonb), true);
    v_result := jsonb_set(v_result, '{entry_pix_expires_at}', coalesce(to_jsonb(v_entry_pix_expires_at), 'null'::jsonb), true);
  end if;
  if v_allowed then return v_result; end if;

  v_result := jsonb_set(v_result, '{entry_pix}', 'null'::jsonb, true);
  v_result := jsonb_set(v_result, '{entry_pix_expires_at}', 'null'::jsonb, true);
  select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
  from jsonb_array_elements(coalesce(v_result->'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
  v_result := jsonb_set(v_result, '{installments}', v_items, true);
  v_agreement := v_result->'agreement';
  if jsonb_typeof(v_agreement) = 'object' then
    select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
    from jsonb_array_elements(coalesce(v_agreement->'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
    v_agreement := jsonb_set(v_agreement, '{installments}', v_items, true);
    v_result := jsonb_set(v_result, '{agreement}', v_agreement, true);
  end if;
  return v_result;
end; $$;
