CREATE OR REPLACE FUNCTION public.finish_consultation(p_id uuid, p_status text, p_results jsonb, p_provider_cost_cents bigint, p_failed_items text[], p_error_code text DEFAULT NULL::text) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.bureau_consultations; v_refund bigint;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_status not in ('concluido', 'erro') or p_provider_cost_cents is null or p_provider_cost_cents < 0 then
    raise exception 'invalid result' using errcode = '22023';
  end if;
  select * into v_row from public.bureau_consultations where id = p_id for update;
  if not found then raise exception 'consultation not found' using errcode = 'P0002'; end if;
  if v_row.status <> 'processando' then return null; end if;

  if p_status = 'erro' then
    v_refund := v_row.charged_cents;
  else
    select coalesce(sum((v_row.item_prices -> f ->> 'store')::bigint), 0) into v_refund
    from (select distinct f from unnest(coalesce(p_failed_items, '{}')) f where f = any (v_row.items)) failed;
    v_refund := least(v_refund, v_row.charged_cents);
  end if;
  if v_row.source = 'operator' then v_refund := 0; end if;

  update public.bureau_consultations
  set status = p_status, results = p_results, provider_cost_cents = p_provider_cost_cents, refunded_cents = v_refund,
      error_code = left(p_error_code, 60), finished_at = now()
  where id = p_id;
  if v_refund > 0 then
    perform private.store_credit_move(v_row.store_id, 'estorno', v_refund, p_id, null, null, null);
  end if;
  return v_refund;
end; $$;
