CREATE OR REPLACE FUNCTION private.portal_view_before_entry_contract_consent(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_result jsonb;
  v_sale_id uuid;
  v_review boolean;
  v_update boolean;
  v_items jsonb;
  v_agreement jsonb;
begin
  v_result := private.portal_view_before_proof_gate(p_token);
  if v_result is null then return null; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then return null; end if;
  select exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open')
    into v_review;
  v_update := not v_review and exists(select 1 from public.sale_payment_creations c
    where c.sale_id = v_sale_id and c.kind = 'payment_proof' and c.expires_at > now());
  v_result := v_result || jsonb_build_object('payment_review_pending', v_review, 'payment_update_pending', v_update);
  if not v_review and not v_update then return v_result; end if;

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
